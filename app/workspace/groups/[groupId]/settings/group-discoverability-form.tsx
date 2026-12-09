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
          <h2>Make this group public</h2>
        </div>
      </div>
      <form action={setGroupDiscoverability} className="ak-discovery-settings-form">
        <input type="hidden" name="group_id" value={groupId} />
        <label className="ak-discovery-choice">
          <input type="checkbox" name="is_discoverable" value="true" defaultChecked={enabled} />
          <span><strong>Public groups are listed on search results</strong><small>Other Akiba users can request to join.</small></span>
        </label>
        <button className="workspace-primary" type="submit">Save discovery setting</button>
      </form>
    </section>
  );
}
