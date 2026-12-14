"use client";

import { ArrowDownRight, ArrowUpRight, Flame, Headphones, Info, Radio, Users } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import type { ReactNode } from "react";

import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { GlassCard } from "@/components/ui/glass-card";
import { daysBetween, durationParts, formatDay, formatDuration, formatRangeLabel, percentChange } from "@/lib/insights/ranges";
import type { InsightsRange, ListeningSummary } from "@/lib/insights/types";

import { DailyChart } from "./daily-chart";
import { ClearHistory, RangePicker, TimeZoneNote } from "./insight-controls";
import { CompanionList, GenreSection, TopSongs } from "./insight-sections";

function Card({ id, title, children, className }: { id: string; title: string; children: ReactNode; className?: string }) {
  return (
    <GlassCard as="section" aria-labelledby={id} padded className={className}>
      <h2 id={id} className="text-lg font-bold text-ink">
        {title}
      </h2>
      {children}
    </GlassCard>
  );
}

function Tile({ icon, label, value, note }: { icon: ReactNode; label: string; value: string; note?: string }) {
  return (
    <li className="glass rounded-card p-5">
      <span className="text-accent-text">{icon}</span>
      <p className="mt-3 text-2xl font-bold tracking-tight text-ink tabular-nums sm:text-3xl">{value}</p>
      <p className="text-sm text-ink-muted">{label}</p>
      {note ? <p className="mt-1 text-xs text-ink-faint">{note}</p> : null}
    </li>
  );
}

/** The split between time SONORA could check and time the player reported, as a bar and two lines of words. */
function TrustSplit({ verified, reported }: { verified: number; reported: number }) {
  const total = verified + reported;
  if (total === 0) return null;
  const verifiedShare = Math.round((verified / total) * 100);
  return (
    <div className="mt-5">
      <div className="flex h-2.5 overflow-hidden rounded-full bg-ink/10" role="img" aria-label={`${verifiedShare}% verified, ${100 - verifiedShare}% reported by your player`}>
        <div className="h-full bg-[image:var(--btn-bg)]" style={{ width: `${verifiedShare}%` }} />
        <div className="h-full bg-ink/35" style={{ width: `${100 - verifiedShare}%` }} />
      </div>
      <dl className="mt-3 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
        <div className="flex items-center justify-between gap-3">
          <dt className="text-ink-muted">Verified (YouTube rooms)</dt>
          <dd className="font-semibold text-ink tabular-nums">{formatDuration(verified)}</dd>
        </div>
        <div className="flex items-center justify-between gap-3">
          <dt className="text-ink-muted">Reported by your player (Spotify rooms)</dt>
          <dd className="font-semibold text-ink tabular-nums">{formatDuration(reported)}</dd>
        </div>
      </dl>
    </div>
  );
}

/** Your own listening: totals, trend, days, songs, genres, companions, and how it is all counted. Only you ever see it. */
export function InsightsView({ summary, range, storedZone }: { summary: ListeningSummary; range: InsightsRange; storedZone: string | null }) {
  const reduceMotion = useReducedMotion();
  const { totals } = summary;
  const dayCount = daysBetween(range.from, range.to);
  const change = percentChange(totals.seconds, summary.previous.seconds);
  const hasAnyHistory = summary.firstDay !== null;
  const hasListening = totals.seconds > 0;

  return (
    <motion.div data-fade-in="" initial={reduceMotion ? false : { opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.45, ease: "easeOut" }}>
      <PageHeader title="Insights" description="Your own listening, counted by SONORA from the rooms you play music in. Only you can see this page." />

      <div className="mt-6">
        <RangePicker range={range} today={summary.today} />
        <p className="mt-3 text-sm text-ink-muted">{formatRangeLabel(range)}</p>
      </div>

      {!hasAnyHistory ? (
        <div className="mt-8">
          <EmptyState
            icon={<Headphones className="size-6" />}
            title="Nothing counted yet"
            description="SONORA starts counting when you play music in a room. Open a room, press play, and your first minutes appear here. Listening from before this page existed can not be counted."
            action={
              <Button href="/rooms" variant="secondary">
                Open rooms
              </Button>
            }
          />
        </div>
      ) : (
        <>
          <GlassCard as="section" strong aria-labelledby="total-heading" className="mt-8 p-6 sm:p-8">
            <h2 id="total-heading" className="text-sm font-semibold tracking-wide text-ink-faint uppercase">
              Time listened
            </h2>
            <div className="mt-2 flex flex-wrap items-end gap-x-5 gap-y-2">
              <p className="flex flex-wrap items-baseline gap-x-1 font-display leading-none text-ink tabular-nums" aria-label={formatDuration(totals.seconds)}>
                {durationParts(totals.seconds).map((part) => (
                  <span key={part.unit} className="inline-flex items-baseline gap-1 pr-2" aria-hidden="true">
                    <span className="text-5xl sm:text-6xl">{part.value}</span>
                    <span className="text-xl text-ink-muted sm:text-2xl">{part.unit}</span>
                  </span>
                ))}
              </p>
              {change !== null ? (
                <p className={`inline-flex items-center gap-1 pb-1 text-sm font-semibold ${change >= 0 ? "text-success" : "text-ink-muted"}`}>
                  {change >= 0 ? <ArrowUpRight className="size-4" aria-hidden="true" /> : <ArrowDownRight className="size-4" aria-hidden="true" />}
                  {change >= 0 ? "+" : ""}
                  {change}% <span className="font-normal text-ink-faint">than the {dayCount} days before</span>
                </p>
              ) : (
                <p className="pb-1 text-sm text-ink-faint">{hasListening ? "Nothing to compare with before this range." : "Nothing listened in this range."}</p>
              )}
            </div>
            <TrustSplit verified={totals.verifiedSeconds} reported={totals.reportedSeconds} />
          </GlassCard>

          <ul className="mt-6 grid grid-cols-2 gap-4 lg:grid-cols-4" aria-label="Highlights">
            <Tile icon={<Radio className="size-5" aria-hidden="true" />} label="Sessions" value={String(totals.sessions)} note="Listening of 2 minutes or more" />
            <Tile icon={<Headphones className="size-5" aria-hidden="true" />} label="Active days" value={`${totals.activeDays} of ${dayCount}`} note="Days with 2 minutes or more" />
            <Tile icon={<Flame className="size-5" aria-hidden="true" />} label="Day streak" value={String(summary.streak.current)} note={`Longest ever: ${summary.streak.longest}`} />
            <Tile icon={<Users className="size-5" aria-hidden="true" />} label="Listened together" value={formatDuration(totals.sharedSeconds)} note="With someone else in the room" />
          </ul>

          <Card id="days-heading" title="Day by day" className="mt-6">
            {hasListening ? (
              <div className="mt-4">
                <DailyChart days={summary.days} today={summary.today} />
                <p className="mt-2 text-xs text-ink-faint">
                  {totals.nightSeconds > 0 ? `${formatDuration(totals.nightSeconds)} of it was between midnight and 5 am. ` : ""}
                  {dayCount > 40 ? "Each bar covers a few days." : "Hover or focus a bar for the day."}
                </p>
              </div>
            ) : (
              <p className="mt-3 text-sm text-ink-muted">
                No listening in this range. Your record starts on {formatDay(summary.firstDay!)}; pick a range that includes it.
              </p>
            )}
          </Card>

          <div className="mt-6 grid gap-6 lg:grid-cols-2">
            <Card id="songs-heading" title="Most listened songs">
              <TopSongs tracks={summary.topTracks} />
            </Card>
            <Card id="genres-heading" title="Genres">
              <GenreSection from={range.from} to={range.to} hasSpotifyTime={totals.reportedSeconds > 0} />
            </Card>
          </div>

          <Card id="companions-heading" title="Who you listen with" className="mt-6">
            <CompanionList companions={summary.companions} />
          </Card>
        </>
      )}

      <GlassCard as="section" aria-labelledby="how-heading" padded className="mt-6">
        <details>
          <summary id="how-heading" className="flex cursor-pointer items-center gap-2 text-lg font-bold text-ink">
            <Info className="size-5 text-accent-text" aria-hidden="true" /> How this is counted
          </summary>
          <ul className="mt-4 list-disc space-y-2 pl-5 text-sm leading-6 text-ink-muted">
            <li>Your page tells SONORA about every 30 seconds that it is in a room, visible and playing. Only the real time between two such moments is counted, never more than 45 seconds at once, and never more than the time that really passed.</li>
            <li>A pause, a hidden page or a closed page counts nothing. Up to 30 seconds at the end of each stretch is not counted.</li>
            <li>You can only listen in one place at a time: a second tab or room does not add up.</li>
            <li>A session counts after 2 minutes; a day is active with 2 minutes. Group time is counted only while someone else in the same room was also listening.</li>
            <li>
              <strong className="text-ink">Verified</strong> time is in YouTube rooms, where the room&apos;s own saved state also said the music was playing. <strong className="text-ink">Reported</strong> time is in Spotify rooms, where each person plays on their own Spotify and only your player says it is playing; SONORA can not check that.
            </li>
            <li>Nothing before this page existed is counted, and nothing is ever filled in or guessed.</li>
          </ul>
        </details>
      </GlassCard>

      <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
        <TimeZoneNote storedZone={storedZone} effectiveZone={summary.timeZone} />
        <ClearHistory hasHistory={hasAnyHistory} />
      </div>
    </motion.div>
  );
}
