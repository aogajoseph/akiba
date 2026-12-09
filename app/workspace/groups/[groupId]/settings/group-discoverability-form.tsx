"use client";

import { useState } from "react";
import { useFormStatus } from "react-dom";
import { setGroupDiscoverability } from "@/app/workspace/actions";

function SaveDiscoverySettingButton({ disabled }: { disabled: boolean }) {
  const { pending } = useFormStatus();

  return (
    <button className="workspace-primary" type="submit" disabled={disabled || pending}>
      {pending ? "Saving discovery setting..." : "Save discovery setting"}
    </button>
  );
}

export default function GroupDiscoverabilityForm({
  groupId,
  enabled,
}: {
  groupId: string;
  enabled: boolean;
}) {
  const [isDiscoverable, setIsDiscoverable] = useState(enabled);

  return (
    <section className="ak-workspace-card ak-settings-section ak-discovery-settings">
      <div className="ak-workspace-card-heading">
        <div>
          <span className="ak-section-eyebrow">SEARCH &amp; DISCOVERY</span>
          <h2>Set group visibility</h2>
        </div>
      </div>
      <form action={setGroupDiscoverability} className="ak-discovery-settings-form">
        <input type="hidden" name="group_id" value={groupId} />
        <label className="ak-discovery-choice">
          <input type="checkbox" name="is_discoverable" value="true" checked={isDiscoverable} onChange={(event) => setIsDiscoverable(event.target.checked)} />
          <span><strong>Make this group public</strong><small>Public groups are listed on search results so other Akiba users can request to join</small></span>
        </label>
        <SaveDiscoverySettingButton disabled={!isDiscoverable} />
      </form>
    </section>
  );
}
