"use client";

import { useEffect, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";

type Props = {
  initialValue: string;
  totalCount: number;
  children: ReactNode;
};

export default function MembershipSearch({ initialValue, totalCount, children }: Props) {
  const [value, setValue] = useState(initialValue);
  const [visibleCount, setVisibleCount] = useState(totalCount);
  const listRef = useRef<HTMLDivElement>(null);

  function applyFilter(nextValue: string) {
    const term = nextValue.trim().toLocaleLowerCase();
    const rows = listRef.current?.querySelectorAll<HTMLElement>("[data-member-search]");
    let matches = 0;

    rows?.forEach((row) => {
      const searchableText = row.dataset.memberSearch?.toLocaleLowerCase() ?? "";
      const isMatch = !term || searchableText.includes(term);
      row.hidden = !isMatch;
      row.style.display = isMatch ? "" : "none";
      if (isMatch) matches += 1;
    });

    setVisibleCount(matches);
  }

  useEffect(() => {
    applyFilter(value);
    // The participant rows are server-rendered once and remain stable while typing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function handleChange(nextValue: string) {
    setValue(nextValue);
    applyFilter(nextValue);
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    applyFilter(value);
  }

  return (
    <>
      <form method="get" className="ak-membership-search-form" role="search" onSubmit={handleSubmit}>
        <label htmlFor="memberSearch">Find Participants</label>
        <div>
          <input
            id="memberSearch"
            name="memberSearch"
            type="search"
            placeholder="Name, username or role"
            value={value}
            onChange={(event) => handleChange(event.target.value)}
          />
          <button type="submit">Search</button>
        </div>
      </form>
      <div className="ak-membership-results-meta" aria-live="polite">
        <span>{value.trim() ? `Showing ${visibleCount} of ${totalCount} people` : `${totalCount} active ${totalCount === 1 ? "person" : "people"}`}</span>
      </div>
      <div ref={listRef}>
        {children}
        {visibleCount === 0 && <div className="ak-workspace-empty"><strong>No results found for {value.trim()}</strong></div>}
      </div>
    </>
  );
}
