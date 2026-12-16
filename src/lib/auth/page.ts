import "server-only";
import { notFound, redirect } from "next/navigation";
import { AppError } from "@/lib/http/errors";

/** Runs a guard for a page: signed out goes to sign-in; no access looks the same as not existing. */
export async function guardPage<T>(guard: () => Promise<T>): Promise<T> {
  try {
    return await guard();
  } catch (error) {
    if (error instanceof AppError && error.status === 401) redirect("/signin");
    if (error instanceof AppError && (error.status === 403 || error.status === 404)) notFound();
    throw error;
  }
}
