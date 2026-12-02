import { setGroupDiscoverability } from "@/app/workspace/actions";

export default function GroupDiscoverabilityForm({
  groupId,
  enabled,
}: {
  groupId: string;
  enabled: boolean;
}) {
  return (
    <section className="ak-workspace-card ak-settings-section ak-discovery-settings">
      <div className="ak-workspace-card-heading">
        <div>
          <span className="ak-section-eyebrow">SEARCH &amp; DISCOVERY</span>
          <h2>{enabled ? "Your group is discoverable" : "Keep this group unlisted"}</h2>
          <p>Choose whether signed-in Akiba users can find this group in search. Discovery shows only the group description and basic public details—not chats, members, contributions or financial records.</p>
        </div>
      </div>
      <form action={setGroupDiscoverability} className="ak-discovery-settings-form">
        <input type="hidden" name="group_id" value={groupId} />
        <label className="ak-discovery-choice">
          <input type="checkbox" name="is_discoverable" value="true" defaultChecked={enabled} />
          <span><strong>List this group in Search &amp; Discovery</strong><small>People can request to join. Only the Group Creator can approve or decline a request.</small></span>
        </label>
        <button className="workspace-primary" type="submit">Save discovery setting</button>
      </form>
    </section>
  );
}
