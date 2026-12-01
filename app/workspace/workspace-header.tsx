"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { useEffect, useRef, useState } from "react";
import { signOut } from "@/app/auth-actions";
import { createClient } from "@/lib/supabase/client";

type GroupResult = { id: string; name: string; description: string | null };

type Props = {
  displayName: string;
  username: string | null;
  avatarUrl: string | null;
  controls: ReactNode;
};

export default function WorkspaceHeader({ displayName, username, avatarUrl, controls }: Props) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<GroupResult[]>([]);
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
    if (!trimmedQuery) {
      setResults([]);
      setSearching(false);
      setSearchError(false);
      return;
    }
    let active = true;
    const timer = window.setTimeout(async () => {
      setSearching(true);
      setSearchError(false);
      try {
        const supabase = createClient();
        const { data, error } = await supabase
          .from("akiba_groups")
          .select("id,name,description")
          .ilike("name", "%" + trimmedQuery.replace(/[\\%_]/g, "") + "%")
          .order("created_at", { ascending: false })
          .limit(6);
        if (!active) return;
        if (error) throw error;
        setResults((data ?? []) as GroupResult[]);
      } catch {
        if (active) {
          setResults([]);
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
            placeholder="Search your groups"
            aria-label="Search your groups"
            aria-expanded={searchOpen}
            aria-controls="ak-workspace-search-results"
            onFocus={() => { setSearchOpen(true); setAccountOpen(false); window.dispatchEvent(new CustomEvent("akiba:workspace-overlay", { detail: "search" })); }}
            onChange={(event) => { setQuery(event.target.value); setSearchOpen(true); window.dispatchEvent(new CustomEvent("akiba:workspace-overlay", { detail: "search" })); }}
          />
          <kbd>Ctrl/⌘ K</kbd>
        </label>
        {searchOpen && trimmedQuery && (
          <div className="ak-workspace-search-results" id="ak-workspace-search-results" role="listbox" aria-label="Group search results">
            {searching ? <p role="status">Searching groups…</p> : searchError ? <p role="status">Search is temporarily unavailable. Try again.</p> : results.length === 0 ? <p role="status">No groups found for “{trimmedQuery}”.</p> : results.map((group) => (
              <Link role="option" aria-selected="false" key={group.id} href={"/workspace/groups/" + group.id} onClick={() => { setSearchOpen(false); setQuery(""); }}>
                <span className="ak-workspace-search-result-icon" aria-hidden="true">◎</span>
                <span><strong>{group.name}</strong>{group.description && <small>{group.description}</small>}</span>
                <span aria-hidden="true">↗</span>
              </Link>
            ))}
            <div className="ak-workspace-search-hint">Search matches group names</div>
          </div>
        )}
      </div>
      <div className="ak-topbar-context"><strong>Your workspace</strong><span>Groups, conversations, and shared plans</span></div>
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
