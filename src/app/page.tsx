import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/guards";
import { guardPage } from "@/lib/auth/page";

export default async function Home() {
  await guardPage(requireUser);
  redirect("/firms");
}
