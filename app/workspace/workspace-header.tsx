"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { useEffect, useRef, useState } from "react";
import { signOut } from "@/app/auth-actions";
import { createClient } from "@/lib/supabase/client";

type DiscoveryResult = {
  result_type: "person" | "group"; result_id: string | null;
  username: string | null; display_name: string | null; avatar_path: string | null; bio: string | null;
  group_name: string | null; group_description: string | null; group_purpose: string | null;
  group_type: string | null; group_image_path: string | null;
  creator_username: string | null; creator_display_name: string | null; creator_avatar_path: string | null;
  member_count: number | string | null; join_status: string | null; sort_rank: number;
};

type Props = {
  displayName: string;
  username: string | null;
  avatarUrl: string | null;
  controls: ReactNode;
};

export default function WorkspaceHeader({ displayName, username, avatarUrl, controls }: Props) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [people, setPeople] = useState<DiscoveryResult[]>([]);
  const [groups, setGroups] = useState<DiscoveryResult[]>([]);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const searchRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const accountRef = useRef<HTMLDivElement>(null);
  const trimmedQuery = query.trim();

  useEffect(() => {
    const onShortcut = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        searchInputRef.current?.focus();
        setSearchOpen(true);
      }
    };
    window.addEventListener("keydown", onShortcut);
    return () => window.removeEventListener("keydown", onShortcut);
  }, []);

  useEffect(() => {
    if (!trimmedQuery) return;
    let active = true;
    const timer = window.setTimeout(async () => {
      setSearching(true);
      setSearchError(false);
      try {
        const supabase = createClient();
        const { data, error } = await supabase.rpc("akiba_search_discovery", {
          p_query: trimmedQuery,
          p_limit: 6,
        });
        if (!active) return;
        if (error) throw error;
        const rows = (data ?? []) as DiscoveryResult[];
        setPeople(rows.filter((row) => row.result_type === "person"));
        setGroups(rows.filter((row) => row.result_type === "group"));
      } catch {
        if (active) {
          setPeople([]);
          setGroups([]);
          setSearchError(true);
        }
      } finally {
        if (active) setSearching(false);
      }
    }, 220);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [trimmedQuery]);

  useEffect(() => {
    const onOverlay = (event: Event) => {
      const source = (event as CustomEvent<string>).detail;
      if (source !== "account") setAccountOpen(false);
      if (source !== "search") setSearchOpen(false);
    };
    window.addEventListener("akiba:workspace-overlay", onOverlay);
    return () => window.removeEventListener("akiba:workspace-overlay", onOverlay);
  }, []);

  useEffect(() => {
    if (!searchOpen && !accountOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!searchRef.current?.contains(target)) setSearchOpen(false);
      if (!accountRef.current?.contains(target)) setAccountOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setSearchOpen(false);
        setAccountOpen(false);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [searchOpen, accountOpen]);

  const initials = displayName.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase() || "A";

  return (
    <header className="ak-topbar ak-workspace-polished-topbar">
      <div className="ak-workspace-header-search" ref={searchRef}>
        <label className="ak-workspace-search-field">
          <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8" /><path d="m16 16 4.5 4.5" /></svg>
          <input
            type="search"
            value={query}
            placeholder="Find people or groups..."
            aria-label="Search people and groups"
            aria-expanded={searchOpen}
            aria-controls="ak-workspace-search-results"
            onKeyDown={(event) => { if (event.key === "Enter" && trimmedQuery.length >= 2) { event.preventDefault(); setSearchOpen(false); router.push("/workspace/discover?query=" + encodeURIComponent(trimmedQuery)); } }}
            onFocus={() => { setSearchOpen(true); setAccountOpen(false); window.dispatchEvent(new CustomEvent("akiba:workspace-overlay", { detail: "search" })); }}
            onChange={(event) => { setQuery(event.target.value); setPeople([]); setGroups([]); setSearching(false); setSearchError(false); setSearchOpen(true); window.dispatchEvent(new CustomEvent("akiba:workspace-overlay", { detail: "search" })); }}
          />
        </label>
        {searchOpen && trimmedQuery && (
          <div className="ak-workspace-search-results" id="ak-workspace-search-results" role="region" aria-label="Search & Discovery results">
            {searching ? <p role="status">Searching for “{trimmedQuery}”…</p> : searchError ? <p role="alert">Search is temporarily unavailable. Try again.</p> : null}
            <section className="ak-discovery-result-section" aria-label="People">
              <h3>People</h3>
              {!searching && !searchError && people.length === 0 ? <p className="ak-discovery-category-empty">No people found for “{trimmedQuery}”.</p> : null}
              {people.map((person) => {
                const photo = person.avatar_path ? createClient().storage.from("avatars").getPublicUrl(person.avatar_path).data.publicUrl : null;
                const initial = (person.display_name || person.username || "A").trim().slice(0, 1).toUpperCase();
                return <Link className="ak-discovery-result" key={person.username} href={"/workspace/people/" + person.username} onClick={() => { setSearchOpen(false); setQuery(""); }}>
                  {photo ? <img src={photo} alt="" /> : <span className="ak-discovery-result-avatar">{initial}</span>}
                  <span><strong>{person.display_name}</strong><small>@{person.username}{person.bio ? " · " + person.bio : ""}</small></span>
                  <span aria-hidden="true">↗</span>
                </Link>;
              })}
            </section>
            <section className="ak-discovery-result-section" aria-label="Groups">
              <h3>Groups</h3>
              {!searching && !searchError && groups.length === 0 ? <p className="ak-discovery-category-empty">No groups found for “{trimmedQuery}”.</p> : null}
              {groups.map((group) => {
                const photo = group.group_image_path ? createClient().storage.from("group-images").getPublicUrl(group.group_image_path).data.publicUrl : null;
                return <Link className="ak-discovery-result" key={group.result_id} href={"/workspace/discover/groups/" + group.result_id} onClick={() => { setSearchOpen(false); setQuery(""); }}>
                  {photo ? <img src={photo} alt="" /> : <span className="ak-discovery-result-avatar">◎</span>}
                  <span><strong>{group.group_name}</strong><small>{group.group_description || "Public group"}{group.join_status === "pending" ? " · Join request pending" : ""}</small></span>
                  <span aria-hidden="true">↗</span>
                </Link>;
              })}
            </section>
            <Link className="ak-discovery-see-all" href={"/workspace/discover?query=" + encodeURIComponent(trimmedQuery)} onClick={() => { setSearchOpen(false); }}>See all results for “{trimmedQuery}”</Link>
          </div>
        )}
      </div>
      <div className="ak-topbar-right">
        {controls}
        <div className="ak-workspace-account-menu" ref={accountRef}>
          <button className="ak-topbar-avatar ak-workspace-account-trigger" type="button" aria-label="Open account menu" aria-expanded={accountOpen} aria-haspopup="menu" onClick={() => { const next = !accountOpen; setAccountOpen(next); setSearchOpen(false); if (next) window.dispatchEvent(new CustomEvent("akiba:workspace-overlay", { detail: "account" })); }}>
            {avatarUrl ? <img src={avatarUrl} alt="" /> : initials}
          </button>
          {accountOpen && <div className="ak-workspace-account-tray" role="menu" aria-label="Account menu">
            <div className="ak-workspace-account-identity">
              {avatarUrl ? <img src={avatarUrl} alt="" /> : <span>{initials}</span>}
              <div><strong>{displayName}</strong><small>{username ? "@" + username : "Akiba member"}</small></div>
            </div>
            <div className="ak-workspace-account-links">
              <Link role="menuitem" href="/workspace/profile" onClick={() => setAccountOpen(false)}>Your profile</Link>
              <Link role="menuitem" href="/workspace/account-settings" onClick={() => setAccountOpen(false)}>Account settings</Link>
            </div>
            <form action={signOut}><button role="menuitem" type="submit">Sign out</button></form>
          </div>}
        </div>
      </div>
    </header>
  );
}
