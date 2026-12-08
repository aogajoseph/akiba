"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";

type Props = {
  initialValue: string;
};

export default function MembershipSearch({ initialValue }: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [value, setValue] = useState(initialValue);

  function handleChange(nextValue: string) {
    setValue(nextValue);
    const params = new URLSearchParams(searchParams.toString());
    if (nextValue.trim()) {
      params.set("memberSearch", nextValue);
    } else {
      params.delete("memberSearch");
    }
    const query = params.toString();
    router.replace(query ? pathname + "?" + query : pathname, { scroll: false });
  }

  return (
    <form method="get" className="ak-membership-search-form" role="search">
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
  );
}
