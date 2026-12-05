"use client";

import { useEffect, useId, useRef, useState } from "react";

function normalize(text) {
  return text.trim().toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
}

export function SmsDestinationSearch({ children }) {
  const inputId = useId();
  const table = useRef(null);
  const [matches, setMatches] = useState(null);
  const [ready, setReady] = useState(false);

  useEffect(() => setReady(true), []);

  // The MDX table is also the full no-JavaScript and Markdown version.
  function filterDestinations(event) {
    const query = normalize(event.currentTarget.value);
    const rows = Array.from(table.current.querySelectorAll("tbody tr"));
    const code = "(" + query.toUpperCase() + ")";
    const exactCode = query.length === 2 && rows.some(row => row.cells[0].textContent.endsWith(code));
    let visible = 0;
    for (const row of rows) {
      const destination = row.cells[0].textContent;
      const name = destination.replace(/\s*\([A-Z]{2}\)$/, "");
      const show = exactCode ? destination.endsWith(code) : normalize(name).includes(query);
      row.hidden = !show;
      if (show) visible++;
    }
    setMatches(query ? visible : null);
  }

  return (
    <div>
      <div className="[@media(scripting:none)]:hidden">
        <label htmlFor={inputId} className="block font-medium">Find a country</label>
        <input
          id={inputId}
          type="search"
          disabled={!ready}
          aria-controls={inputId + "-results"}
          placeholder="Country name or code, e.g. Belgium or BE"
          className="mt-2 w-full rounded-lg border border-fd-border bg-fd-card px-3 py-2 text-sm text-fd-foreground focus-visible:outline-2 focus-visible:outline-fd-ring"
          onChange={filterDestinations}
        />
        <div role="status" className="mt-2 text-sm text-fd-muted-foreground">
          {matches === 0 && <>No matching destination. <a href="#if-your-destination-is-missing">See activation options.</a></>}
          {matches > 0 && <>{matches} {matches === 1 ? "destination matches" : "destinations match"}</>}
        </div>
      </div>
      <div ref={table} id={inputId + "-results"} className="[&_tr[hidden]]:hidden">{children}</div>
    </div>
  );
}
