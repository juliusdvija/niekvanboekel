"use server";

import { revalidatePath, updateTag } from "next/cache";
import { redirect } from "next/navigation";
import { INBOX_TAG, deleteInboxPost, getUnsyncedPosts } from "@/lib/inbox";
import { checkPassword, createSession, destroySession, isAuthenticated } from "@/lib/auth";

export type LoginState = { error?: string };

async function requireAuth(): Promise<void> {
  if (!(await isAuthenticated())) {
    throw new Error("Niet geautoriseerd.");
  }
}

export async function login(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const password = String(formData.get("password") ?? "");
  if (!checkPassword(password)) {
    return { error: "Onjuist wachtwoord." };
  }
  await createSession();
  redirect("/beheer");
}

export async function logout(): Promise<void> {
  await destroySession();
  redirect("/beheer");
}

export async function deletePost(id: string): Promise<void> {
  await requireAuth();
  const post = (await getUnsyncedPosts()).find((candidate) => candidate.id === id);
  if (post) await deleteInboxPost(post);
  updateTag(INBOX_TAG);
  revalidatePath("/beheer");
  revalidatePath("/");
}
