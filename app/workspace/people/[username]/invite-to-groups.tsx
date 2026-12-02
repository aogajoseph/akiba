import Link from "next/link";
import { sendGroupInvitationsByUsername } from "@/app/workspace/actions";

type GroupOption = { id: string; name: string };

export default function InviteToGroups({
  username,
  groups,
}: {
  username: string;
  groups: GroupOption[];
}) {
  if (!groups.length) {
    return (
      <section className="ak-panel ak-profile-invite-panel">
        <div className="ak-panel-heading"><div><h2>Invite to a group</h2><p>You need to be an active member of a group to invite someone.</p></div></div>
        <Link className="ak-panel-footer" href="/workspace/groups">View your groups</Link>
      </section>
    );
  }

  return (
    <section className="ak-panel ak-profile-invite-panel">
      <div className="ak-panel-heading"><div><h2>Invite to your groups</h2><p>Choose one or more groups. The person will receive invitations in their Akiba account and must accept each one.</p></div></div>
      <form action={sendGroupInvitationsByUsername} className="ak-profile-invite-form">
        <input type="hidden" name="username" value={username} />
        <div className="ak-profile-invite-options">
          {groups.map((group) => (
            <label key={group.id}>
              <input type="checkbox" name="group_id" value={group.id} />
              <span>{group.name}</span>
            </label>
          ))}
        </div>
        <button className="ak-primary" type="submit">Send group invitation</button>
      </form>
    </section>
  );
}
