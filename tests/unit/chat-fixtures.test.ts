// Opt-in PostgreSQL retrieval proof against the original UBI PDFs and Phase 3's saved OCR responses.
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";
import { extract } from "@/lib/extraction/extract";
import { buildFacts } from "@/lib/extraction/facts";
import type { StoredPage } from "@/lib/processing/contract";
import { buildPassages } from "@/lib/processing/passages";
import { reader } from "@/lib/processing/reader";
import { readAnswer } from "@/lib/processing/vision";
import { assembleEvidence } from "@/lib/retrieval/assemble";
import { candidateSchema, snapshotSchema, type Evidence } from "@/lib/retrieval/evidence";
import { queryTerms, requestedParties, wantsDeadline, wantsIdentifiers } from "@/lib/retrieval/query";
import { eligibleExcerpts, validateAnswer } from "@/lib/answers/grounding";

const url = process.env.PHASE4_TEST_DATABASE;
const fixtureRoot = process.env.FIXTURES_DIR;
const savedOcr = process.env.PHASE4_SAVED_OCR;
const psql = process.env.PHASE4_PSQL ?? "psql";
const quote = (value: string | null) => value === null ? "null" : `'${value.replaceAll("'", "''")}'`;
const json = (value: unknown) => `${quote(JSON.stringify(value))}::jsonb`;
const array = (values: string[]) => `array[${values.map(quote).join(",")}]::text[]`;

function execute(input: string) {
  const address = new URL(url!);
  if (!["localhost", "127.0.0.1", "[::1]"].includes(address.hostname) || !address.pathname.includes("phase4")) {
    throw new Error("Fixture evaluation needs a disposable loopback PostgreSQL database with phase4 in its name.");
  }
  return execFileSync(psql, ["-XqAt", "-v", "ON_ERROR_STOP=1", "--dbname", url!], {
    input, encoding: "utf8", maxBuffer: 1024 * 1024, timeout: 15_000,
  }).trim();
}

const data = {
  juniper: ["01_Juniper_Transit", "01_steel_tax_invoice.pdf", "02_timber_handwritten_scan.pdf", "03_safety_footwear_invoice.pdf"],
  meridian: ["02_Meridian_Venue_Works", "01_steel_distributor_invoice.pdf", "02_credit_note_with_original_reference.pdf",
    "03_manufacturer_registration_scan.pdf", "04_GST_sectionwise_invoice_register.pdf"],
  cedar: ["03_Cedar_Fulfilment", "01_cold_chain_service_notice.pdf", "02_vendor_agreement_24_pages.pdf"],
};

it.runIf(!!url && !!fixtureRoot && !!savedOcr)("retrieves real UBI fixture evidence and enforces database scope and publication", async () => {
  const actor = randomUUID();
  const unassigned = randomUUID();
  const assigned = randomUUID();
  const other = randomUUID();
  const firm = randomUUID();
  const otherFirm = randomUUID();
  const ids = { juniper: randomUUID(), meridian: randomUUID(), cedar: randomUUID() };
  const files = new Map<string, string>();
  const user = (id: string) => `(${quote(id)},${quote(`${id}@example.test`)})`;
  execute(`insert into auth.users(id,email) values ${[actor, unassigned, assigned, other].map(user).join(",")};
    insert into public.firms(id,name) values (${quote(firm)},'Fixture practice'),(${quote(otherFirm)},'Other practice');
    insert into public.firm_memberships(firm_id,user_id,role) values
      (${quote(firm)},${quote(actor)},'owner'),(${quote(firm)},${quote(assigned)},'accountant'),
      (${quote(firm)},${quote(unassigned)},'accountant'),(${quote(otherFirm)},${quote(other)},'owner');
    insert into public.workspaces(id,firm_id,name) values
      (${quote(ids.juniper)},${quote(firm)},'Juniper'),(${quote(ids.meridian)},${quote(firm)},'Meridian'),
      (${quote(ids.cedar)},${quote(firm)},'Cedar');
    insert into public.workspace_memberships(firm_id,workspace_id,user_id) values
      (${quote(firm)},${quote(ids.cedar)},${quote(assigned)});`);
  const scope = (workspace: string, document: string | null = null, userId = actor) =>
    `${quote(userId)},${quote(ids[workspace as keyof typeof ids])},${quote(document)}`;
  const rpc = (name: string, args: string) => execute(`set role service_role; select public.${name}(${args});`);
  const cacheKey = "a".repeat(64);
  const open = (args: string) => {
    const row = JSON.parse(rpc("chat_read_cache", `${args},'${cacheKey}','answer-v1'`));
    return { ...row, snapshot: snapshotSchema.parse(row.snapshot) };
  };
  const retrieve = (workspace: string, question: string, document: string | null = null) => {
    const args = scope(workspace, document);
    const { snapshot } = open(args);
    const { direct, expanded, exact } = queryTerms(question);
    const started = performance.now();
    const ranked = candidateSchema.array().parse(JSON.parse(rpc("chat_retrieve",
      `${args},${json(snapshot)},${array(direct)},${array(expanded)},${array(exact)},${array(requestedParties(question).roles)},${wantsDeadline(question)},${wantsIdentifiers(question)}`)));
    console.info("Retrieval RPC including psql startup:", Math.round(performance.now() - started), "ms");
    return assembleEvidence(ranked, question);
  };

  try {
    for (const [key, [directory, ...names]] of Object.entries(data)) {
      const workspace = ids[key as keyof typeof ids];
      for (const filename of names) {
        const bytes = readFileSync(path.join(fixtureRoot!, directory!, filename));
        let calls = 0;
        const document = await reader.open({ bytes, mediaType: "application/pdf" }, {
          maxPages: 60, model: () => ({
            name: "saved",
            look: async (_picture, page) => readAnswer(JSON.parse(readFileSync(
              path.join(savedOcr!, `${filename}-${page}-${++calls}.json`), "utf8"))),
          }),
        });
        const pages: StoredPage[] = [];
        try {
          for (let page = 1; page <= document.pageCount; page++) pages.push({ page, ...await document.readPage(page, Date.now() + 100_000) });
        } finally {
          await document.close();
        }
        const extraction = extract(pages);
        const facts = buildFacts(extraction);
        const chunks = buildPassages(pages, extraction);
        const id = randomUUID();
        files.set(filename, id);
        const tenant = `${quote(firm)},${quote(workspace)},${quote(id)}`;
        execute(`begin;
          insert into public.documents(firm_id,workspace_id,id,filename,media_type,size_bytes,sha256,storage_path,
            status,index_generation,page_count,pages_done,ready_at)
          values (${tenant},${quote(filename)},'application/pdf',${bytes.length},sha256(convert_to('${id}','UTF8')),'${id}',
            'ready',1,${pages.length},${pages.length},now());
          insert into public.document_pages(firm_id,workspace_id,document_id,generation,page_no,method,extractor,width,height,rotation,content,warnings)
          select ${tenant},1,page,method,extractor,width,height,rotation,content,warnings
          from jsonb_to_recordset(${json(pages)}) as p(page int,method text,extractor text,width float8,height float8,rotation int,content jsonb,warnings jsonb);
          insert into public.chunks(firm_id,workspace_id,document_id,generation,seq,page_no,line_start,line_end,kind,section,text)
          select ${tenant},1,seq,page,line_start,line_end,kind,section,body
          from jsonb_to_recordset(${json(chunks.map(({ text, ...chunk }) => ({ ...chunk, body: text })))})
            as c(seq int,page int,line_start int,line_end int,kind text,section text,body text);
          insert into public.facts(firm_id,workspace_id,document_id,generation,seq,kind,role,name,value,page_no,line_no,box,review)
          select ${tenant},1,seq,kind,role,name,value,page,line,box,review
          from jsonb_to_recordset(${json(facts)}) as f(seq int,kind text,role text,name text,value text,page int,line int,box jsonb,review bool);
          commit;`);
      }
    }

    function report(label: string, matches: Evidence[]) {
      console.info(label, matches.map((item) => `${item.filename}:p${item.page}:${item.fact ? `${item.fact.role} ${item.fact.value}` : item.section ?? item.kind}`).join(" | "));
    }
    const juniper = retrieve("juniper", "Who supplied our steel stock, timber and safety shoes? What GSTIN is listed for the timber supplier?");
    report("Juniper multi-supplier", juniper);
    const expectedSuppliers = [
      ["01_steel_tax_invoice.pdf", "Northforge Steelworks"],
      ["02_timber_handwritten_scan.pdf", "Cedarline Timber Company"],
      ["03_safety_footwear_invoice.pdf", "Dockstep Industrial Footwear"],
    ];
    for (const [filename, name] of expectedSuppliers) {
      expect(juniper.some((item) => item.filename === filename && (item.fact?.value === name || item.text.includes(name!)))).toBe(true);
    }
    // A plural role, and the client's own name on every invoice, must not crowd the sellers out.
    const plural = retrieve("juniper", "Which suppliers issued invoices to Juniper Transit?");
    report("Juniper plural suppliers", plural);
    for (const [filename, name] of expectedSuppliers) {
      expect(plural.some((item) => item.filename === filename && item.fact?.role === "seller" && item.fact.value === name)).toBe(true);
    }
    const timber = retrieve("juniper", "What GSTIN is listed for the timber supplier?");
    report("Juniper timber GSTIN", timber);
    expect(timber.some(({ fact }) => fact?.role === "seller" && fact.value === "05DEMOX0205T1ZX")).toBe(true);

    const meridian = retrieve("meridian", "Who supplied our steel, who manufactured it, and what GSTIN belongs to the manufacturer?");
    report("Meridian steel", meridian);
    const seller = meridian.find((item) => item.fact?.role === "seller" && item.fact?.value === "Rivetlane Metals Distribution");
    const maker = meridian.find((item) => item.fact?.role === "manufacturer" && item.fact?.value === "Arcbeam Rolling Works");
    const registration = meridian.find((item) => item.fact?.role === "registrant" && item.fact.value === "05DEMOX0105A1ZX");
    expect(seller?.filename).toBe("01_steel_distributor_invoice.pdf");
    expect(maker?.filename).toBe("01_steel_distributor_invoice.pdf");
    expect(registration?.filename).toBe("03_manufacturer_registration_scan.pdf");
    const generated = { selections: [{ kind: "fact", evidenceId: registration!.id, wording: null, roleEvidenceId: maker!.id }] };
    expect(validateAnswer(generated, meridian, "What GSTIN belongs to the manufacturer?")?.answer.status).toBe("answered");

    // Naming the invoice and asking in other words ("sold") must still bring that invoice's seller, despite its busy page.
    const named = retrieve("meridian", "Who sold the steel on invoice RM-071, who manufactured it, and what is the manufacturer's GSTIN?");
    report("Meridian named invoice", named);
    expect(named.find(({ fact }) => fact?.role === "seller")?.fact?.value).toBe("Rivetlane Metals Distribution");
    expect(named.some(({ fact }) => fact?.role === "manufacturer" && fact.value === "Arcbeam Rolling Works")).toBe(true);
    expect(named.some(({ fact }) => fact?.role === "registrant" && fact.value === "05DEMOX0105A1ZX")).toBe(true);

    // A named invoice whose first page is full of matches still gives its own seller, not another invoice's.
    const busy = randomUUID();
    const busyTenant = `${quote(firm)},${quote(ids.meridian)},${quote(busy)}`;
    const busyLines = Array.from({ length: 34 }, (_, index) => `Steel coil batch ${index + 1} on invoice ZQ-5521, dispatched with invoice ZQ-5521 papers.`);
    execute(`begin;
      insert into public.documents(firm_id,workspace_id,id,filename,media_type,size_bytes,sha256,storage_path,status,index_generation,page_count,pages_done,ready_at)
      values (${busyTenant},'busy-steel-invoice.pdf','application/pdf',15,sha256(convert_to('${busy}','UTF8')),'${busy}','ready',1,1,1,now());
      insert into public.document_pages(firm_id,workspace_id,document_id,generation,page_no,method,extractor,width,height,content)
      values (${busyTenant},1,1,'text','fixture',600,800,${json({ version: 1, lines: busyLines.map((text) => ({ text, box: null })) })});
      insert into public.chunks(firm_id,workspace_id,document_id,generation,seq,page_no,line_start,line_end,text)
      select ${busyTenant},1,n,1,n,n,line from unnest(${array(busyLines)}) with ordinality as l(line, n);
      insert into public.facts(firm_id,workspace_id,document_id,generation,seq,kind,role,name,value,page_no,line_no,box,review) values
        (${busyTenant},1,1,'reference','invoice number',null,'ZQ-5521',1,1,null,false),
        (${busyTenant},1,2,'party','seller',null,'Halcyon Forge Supply',1,35,null,false);
      commit;`);
    const crowded = retrieve("meridian", "Who sold the steel on invoice ZQ-5521?");
    report("Meridian busy named invoice", crowded);
    expect(crowded.find(({ fact }) => fact?.role === "seller")?.fact?.value).toBe("Halcyon Forge Supply");
    execute(`delete from public.documents where id = ${quote(busy)};`);

    // A handwritten note holds only what was written, so a question about "the handwritten note" must still find it.
    const handwritten = retrieve("meridian", "What does the handwritten note on the registration scan say?");
    report("Meridian handwritten note", handwritten);
    expect(handwritten.some(({ kind, filename }) => kind === "annotation" && filename === "03_manufacturer_registration_scan.pdf")).toBe(true);

    const invoice = retrieve("meridian", "Which invoice has reference RM-071?", files.get("01_steel_distributor_invoice.pdf"));
    expect(invoice.some(({ fact, text }) => fact?.value === "RM-071" || /\bRM-071\b/.test(text))).toBe(true);

    const register = retrieve("meridian", "Which GSTINs are listed for Mallowleaf Events?");
    report("Meridian shared counterparty name", register);
    const registrations = register.flatMap(({ fact }) => fact?.name === "Mallowleaf Events" ? [fact.value] : []);
    expect(registrations.sort()).toEqual(["05DEMOX0830D1ZX", "05DEMOX0837D1ZX", "05DEMOX0844D1ZX", "05DEMOX0851D1ZX",
      "05DEMOX0858D1ZX", "05DEMOX0865D1ZX", "05DEMOX0872D1ZX", "05DEMOX0879D1ZX"]);
    expect(retrieve("cedar", "What is the CFO’s favourite constellation?")).toEqual([]);

    const cedar = [
      "What is the claim deadline for a delayed temperature-controlled shipment? Does the service notice state a different deadline, or does the agreement supply it?",
      "How long do we have to file a claim if a cold chain delivery arrives late?",
      "When is the last chance to lodge a remedy request for refrigerated freight that was delivered late?",
      "Which clause sets the time limit for reporting lateness on a chilled delivery?",
      "What does clause 13.2 require?",
    ];
    for (const question of cedar) {
      const ranked = retrieve("cedar", question);
      report(question, ranked);
      const operative = ranked.findIndex(({ page, section, text }) => page === 13 && section?.includes("13.2") && text.includes("14"));
      expect(operative, question).toBeGreaterThanOrEqual(0);
      expect(operative, question).toBeLessThan(5);
      if (question === cedar[0]) {
        const notice = ranked.find(({ filename, text }) => filename.includes("service_notice")
          && /does not\s+change or state the filing deadline/i.test(text));
        expect(notice).toBeDefined();
        const rule = ranked[operative]!;
        const policy = eligibleExcerpts(rule).filter((sentence) => /14 calendar days|overrides the standard/i.test(sentence));
        const noticeWording = eligibleExcerpts(notice!).filter((sentence) => /does not change or state/i.test(sentence));
        expect(policy).toHaveLength(2);
        expect(noticeWording).toHaveLength(1);
        const answer = validateAnswer({ selections: [
          ...policy.map((wording) => ({ kind: "excerpt", evidenceId: rule.id, wording, roleEvidenceId: null })),
          ...noticeWording.map((wording) => ({ kind: "excerpt", evidenceId: notice!.id, wording, roleEvidenceId: null })),
        ] }, ranked, question);
        expect(answer?.answer).toMatchObject({ status: "answered", claims: expect.arrayContaining([
          expect.objectContaining({ text: expect.stringContaining("scheduled delivery date") }),
          expect.objectContaining({ text: expect.stringContaining("overrides the standard") }),
          expect.objectContaining({ text: expect.stringContaining("does not change or state") }),
        ]) });
      }
    }

    const noticeId = files.get("01_cold_chain_service_notice.pdf")!;
    expect(retrieve("cedar", cedar[0]!, noticeId).every(({ documentId }) => documentId === noticeId)).toBe(true);
    expect(() => open(scope("cedar", files.get("01_steel_tax_invoice.pdf")))).toThrow(/not_found/);
    for (const userId of [unassigned, other]) expect(() => open(scope("cedar", null, userId))).toThrow(/not_found/);
    expect(open(scope("cedar", null, assigned)).snapshot.ready).toBe(2);
    expect(() => execute(`set role authenticated; select public.chat_history(${quote(actor)},${quote(ids.cedar)});`)).toThrow(/permission denied/);
    expect(() => execute("set role authenticated; select * from private.chat_messages;")).toThrow(/permission denied/);
    expect(() => execute("set role authenticated; insert into private.chat_messages default values;")).toThrow(/permission denied/);

    const args = scope("cedar");
    const snapshot = open(args).snapshot;
    for (const invalid of ["null", "'null'::jsonb", "'{}'::jsonb", "'[]'::jsonb"]) {
      expect(() => rpc("chat_retrieve", [args, invalid, "array['deadline']", "array[]::text[]", "array[]::text[]",
        "array[]::text[]", "true", "false"].join(","))).toThrow(/invalid_chat_snapshot/);
      expect(() => rpc("chat_finish", [args, invalid, "'key'", "'answer-key'", "'question'", "'{}'::jsonb",
        "null", "null"].join(","))).toThrow(/invalid_chat_snapshot/);
    }
    const result = json({ status: "answered" });
    const persist = (version: unknown) => rpc("chat_finish",
      `${args},${json(version)},'${cacheKey}','answer-v1','A question',${result},${json([])},${json({ status: "answered" })}`);
    expect(persist(snapshot)).not.toBe("");
    expect(open(args).answer).toEqual({ status: "answered" });
    expect(JSON.parse(rpc("chat_history", `${quote(assigned)},${quote(ids.cedar)}`))).toEqual([]);
    const newDoc = randomUUID();
    const job = randomUUID();
    const lease = randomUUID();
    const tenant = `${quote(firm)},${quote(ids.cedar)},${quote(newDoc)}`;
    const line = "The provenance registry lists Cerulean Beacon under reference XB-319.";
    execute(`begin;
      insert into public.documents(firm_id,workspace_id,id,filename,media_type,size_bytes,sha256,storage_path,status)
      values (${tenant},'new-filing.pdf','application/pdf',15,
        sha256(convert_to('${newDoc}','UTF8')),'${newDoc}','processing');
      insert into private.jobs(id,firm_id,workspace_id,document_id,state,deadline_at,lease_token,lease_expires_at,stage,page_count)
      values (${quote(job)},${tenant},'running',now() + interval '1 hour',${quote(lease)},now() + interval '1 hour','indexing',1);
      insert into public.document_pages(firm_id,workspace_id,document_id,generation,page_no,method,extractor,width,height,content)
      values (${tenant},1,1,'text','fixture',600,800,${json({ version: 1, lines: [{ text: line, box: null }] })});
      insert into public.extractions(firm_id,workspace_id,document_id,generation,type,data)
      values (${tenant},1,'other',${json({ warnings: [] })});
      insert into public.chunks(firm_id,workspace_id,document_id,generation,seq,page_no,line_start,line_end,text)
      values (${tenant},1,1,1,1,1,${quote(line)});
      commit;`);
    const pending = open(args).snapshot;
    expect(pending.ready).toBe(snapshot.ready);
    expect(pending.processing).toBe(1);
    expect(retrieve("cedar", "What is XB-319?", newDoc)).toEqual([]);
    expect(retrieve("cedar", cedar[0]!).some(({ page }) => page === 13)).toBe(true);
    rpc("publish_document", `${quote(job)},${quote(lease)},1,0`);
    expect(retrieve("cedar", "What is XB-319?", newDoc)).toMatchObject([{ text: line, documentId: newDoc }]);
    const after = open(args);
    expect(after.answer).toBeNull();
    expect(after.snapshot.ready).toBe(snapshot.ready + 1);
    expect(persist(snapshot)).toBe("");
    expect(persist(pending)).toBe("");
    expect(after.snapshot.version).toBe(String(BigInt(snapshot.version) + 1n));
    expect(open(args).answer).toBeNull();
    expect(JSON.parse(rpc("chat_history", `${quote(actor)},${quote(ids.cedar)}`))).toMatchObject([{ result: null }]);
  } finally {
    execute(`delete from public.firms where id in (${quote(firm)},${quote(otherFirm)});
      delete from auth.users where id in (${[actor, unassigned, assigned, other].map(quote).join(",")});`);
  }
}, 150_000);
