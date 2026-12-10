import Link from "next/link";
import { safeInternalPath } from "@/lib/auth/redirect";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import SignupForm from "./signup-form";

type Props = { searchParams: Promise<{ error?: string; next?: string; invitation?: string }> };

export default async function SignupPage({ searchParams }: Props) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const params = await searchParams;
  const requestedNext = safeInternalPath(params.next, "/onboarding");
  const next = /^\/invitations\/[0-9a-f]{64}$/.test(requestedNext) ? "/workspace/invitations" : requestedNext;
  const invitedFlow = params.invitation === "1";
  if (user) redirect(next);
  return <main className="auth-shell"><section className="auth-card">
    <Link href="/" className="auth-brand"><img className="auth-brand-logo" src="/akiba-logo.png" alt="" />Akiba</Link>
    <div className="workspace-eyebrow">{invitedFlow ? "YOUR GROUP INVITATION" : "Do more, together."}</div><h1>{invitedFlow ? "Create an account to join" : "Create your account"}</h1>
    {invitedFlow && <p>You were invited to join a group. Create your Akiba account using the email address that received the invitation. After confirming your email and completing your profile, your invitation will be waiting in your Akiba invitation inbox.</p>}
    {params.error && <p className="auth-error" role="alert">{params.error}</p>}
    <SignupForm next={next} />
    <p className="auth-switch">Already registered? <Link href={"/login?next=" + encodeURIComponent(next) + (invitedFlow ? "&email=" + encodeURIComponent(invitedEmail) : "")}>Sign in</Link></p>
  </section></main>;
}
