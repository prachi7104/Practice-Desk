import type { GroundedAnswer } from "@/lib/answers/grounding";
import { deterministicSelection } from "@/lib/answers/deterministic";
import { ANSWER_VERSION, correction, noAnswer, validateAnswer, verifiedParts } from "@/lib/answers/grounding";
import type { Refused } from "@/lib/answers/prompt";
import { assembleEvidence } from "@/lib/retrieval/assemble";
import type { Candidate, Evidence, Snapshot } from "@/lib/retrieval/evidence";
import type { ChatMessage, ChatResult } from "./types";

export type Cached = { snapshot: Snapshot; evidence: Evidence[] | null; answer: GroundedAnswer | null };
type Failure = NonNullable<ChatResult["unavailable"]>;
type Generation = { value: unknown } | { unavailable: Failure };

export type ChatDependencies = {
  open(): Promise<Cached>;
  retrieve(snapshot: Snapshot): Promise<Candidate[] | null>;
  generate(question: string, evidence: Evidence[], refused?: Refused): Promise<Generation>;
  finish(snapshot: Snapshot, result: ChatResult, evidence: Evidence[] | null, answer: GroundedAnswer | null): Promise<ChatMessage | null>;
};

/** A null snapshot write or retrieval means the caller must retry against the new index. */
export async function runChat(question: string, dependencies: ChatDependencies, documentId: string | null = null) {
  const started = Date.now();
  const { snapshot, evidence: cachedEvidence, answer: cachedAnswer } = await dependencies.open();
  const { ready, processing, failed } = snapshot;
  let evidence = cachedEvidence;
  if (!evidence) {
    const candidates = await dependencies.retrieve(snapshot);
    if (!candidates) return null;
    evidence = assembleEvidence(candidates, question);
  }
  const incomplete = processing > 0 || failed > 0;
  let answer = cachedAnswer;
  let cacheAnswer: GroundedAnswer | null = null;
  let unavailable: Failure | null = null;
  let generation: ChatResult["generation"] = answer ? "reused" : "skipped";

  // One clear structured value for each thing asked is answered from the published facts, through the same checks a
  // model's selection must pass, and without a model call. Anything less goes to the model. A handwritten note is the
  // one thing that stays marked for review.
  const fixed = !answer && evidence.length ? deterministicSelection(question, evidence, documentId) : null;
  const direct = fixed ? validateAnswer(fixed, evidence, question) : null;
  if (direct && direct.answer.status !== "conflict" && direct.answer.uncertainty !== "missing_evidence" && !direct.answer.missing) {
    answer = direct.answer;
    generation = "deterministic";
    if (direct.cacheable && !incomplete) cacheAnswer = answer;
  } else if (!answer && evidence.length) {
    const generated = await dependencies.generate(question, evidence);
    if ("unavailable" in generated) unavailable = generated.unavailable;
    else {
      generation = "fresh";
      let checked = validateAnswer(generated.value, evidence, question);
      let partial: GroundedAnswer | null = null;
      if (!checked) {
        // At most one corrected selection, only when part of the first was verifiable, through the same checks.
        const refused = correction(generated.value, evidence, question);
        const second = refused ? await dependencies.generate(question, evidence, refused) : null;
        if (second && "value" in second) checked = validateAnswer(second.value, evidence, question);
        if (!checked) partial = (second && "value" in second ? verifiedParts(second.value, evidence, question) : null)
          ?? verifiedParts(generated.value, evidence, question);
      }
      if (partial) answer = partial; // never cached: a selection was refused
      else if (!checked) unavailable = "unverified";
      else {
        answer = checked.answer;
        if (checked.cacheable && !incomplete) cacheAnswer = answer;
      }
    }
  }
  if (!answer && !unavailable && !incomplete) {
    answer = noAnswer;
    if (!cachedAnswer) cacheAnswer = answer;
  }
  const status = unavailable ? "unavailable" : incomplete && (!answer || answer.status === "not_found")
    ? "incomplete" : answer?.status ?? "incomplete";
  const result: ChatResult = {
    answerVersion: ANSWER_VERSION, status, answer, evidence, unavailable, generation, ready, processing, failed,
    retrieval: cachedEvidence ? "reused" : "fresh", elapsedMs: Math.max(0, Date.now() - started),
  };

  // Even when a model call fails, completed Ready-only retrieval can be reused. Never save a failure as an answer.
  return dependencies.finish(snapshot, result, !cachedEvidence || cacheAnswer ? evidence : null, cacheAnswer);
}
