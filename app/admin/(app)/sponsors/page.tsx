import { Suspense } from "react";
import { getAllSponsors } from "@/lib/sponsors";
import { EditDrawer } from "../../ui/EditDrawer";
import { PageHeader, PageSkeleton } from "../../ui/PageHeader";
import { checkSetup } from "../../ui/setup";
import { SponsorEditor } from "./SponsorEditor";

export const metadata = { title: "Sponsors | Neon Night admin" };

export default function SponsorsPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Sponsors />
    </Suspense>
  );
}

async function Sponsors() {
  const notice = await checkSetup();
  if (notice) return notice;
  const sponsors = await getAllSponsors();
  const shown = sponsors.filter((s) => !s.hidden).length;

  return (
    <>
      <PageHeader
        title="Sponsors"
        subtitle={
          sponsors.length
            ? `${shown} on the site${sponsors.length > shown ? ` · ${sponsors.length - shown} hidden` : ""} · shown in a “Sponsored by” row on the last screen, in this order`
            : "Logos shown in a “Sponsored by” row on the last screen of the site."
        }
        action={
          <EditDrawer kind="new" label="Add sponsor" title="Add sponsor" subtitle="Their logo appears on the site as soon as you save.">
            <SponsorEditor />
          </EditDrawer>
        }
      />

      {sponsors.length === 0 ? (
        <div className="ad-card ad-empty ad-empty-lg">
          <p>No sponsors yet</p>
          <span>Add a sponsor with their logo; it shows on the site straight away. Transparent PNG or SVG logos look best.</span>
        </div>
      ) : (
        <div className="ad-tg-grid ad-sp-grid">
          {sponsors.map((s, i) => (
            <article key={s.id} className={`ad-tg-card ad-sp-card ${s.hidden ? "is-off" : ""}`}>
              <div className="ad-sp-logo">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={s.logoUrl} alt={`${s.name} logo`} />
              </div>
              <div className="ad-tg-top">
                <h3>{s.name}</h3>
                <div className="ad-tg-pills">
                  {s.hidden ? <span className="ad-pill">Hidden</span> : <span className="ad-pill ad-pill-on-sale">On the site</span>}
                  <span className="ad-pill">#{i + 1}</span>
                </div>
              </div>
              <footer className="ad-tg-foot">
                {s.url ? (
                  <a className="ad-link ad-sp-url" href={s.url} target="_blank" rel="noreferrer">
                    {s.url.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "")}
                  </a>
                ) : (
                  <span>No website link</span>
                )}
                <EditDrawer title={s.name} subtitle="Changes show on the site as soon as you save.">
                  <SponsorEditor sponsor={s} />
                </EditDrawer>
              </footer>
            </article>
          ))}
        </div>
      )}
    </>
  );
}
