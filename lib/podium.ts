// Pure podium ceremony data builders shared by Organizer, Gallery, and Projector views.
import type { Overview } from "./api-types";
import type { EventState, GalleryEntry, GalleryResponse, PodiumSlot } from "./types";

export type CeremonyCategory = "audience" | "jury";

export type AudienceRank = 1 | 2 | 3;

export type CeremonyAwardKey =
  | "audience-3"
  | "audience-2"
  | "audience-1"
  | "bestPixelArt"
  | "mostCreative";

export type FinaleSlot = {
  awardKey: "audience-1" | "bestPixelArt" | "mostCreative";
  categoryLabel: string;
  title: string;
  badge: string;
  accent: string;
  icon: "heart" | "star";
  entry: GalleryEntry | null;
  votes?: number;
};

export type CeremonySlide =
  | { kind: "intro" }
  | {
      kind: "category";
      category: CeremonyCategory;
      stepLabel: string;
      title: string;
      subtitle: string;
      accent: string;
      teasers: { label: string; accent: string }[];
      hasWinners: boolean;
    }
  | {
      kind: "winner";
      category: CeremonyCategory;
      categoryLabel: string;
      awardKey: CeremonyAwardKey;
      place?: AudienceRank;
      badge: string;
      accent: string;
      entry: GalleryEntry;
      votes?: number;
      subtitle: string;
      grandReveal: boolean;
    }
  | {
      kind: "finale";
      winners: FinaleSlot[];
    };

/**
 * Builds the ceremony deck organized strictly by award category:
 *   1. Intro
 *   2. Category 1 — Audience Choice (3rd → 2nd → 1st)
 *   3. Category 2 — Jury Selected (Best Artwork, then Most Creative)
 *   4. Finale — All 3 winning artworks (1st Audience, Best Artwork, Most Creative) in one equal line
 */
export function buildCeremonySlides(gallery: GalleryResponse): CeremonySlide[] {
  const byId = new Map(gallery.entries.map((e) => [e.id, e]));

  const podiumItems = (gallery.awards.podium ?? [])
    .map((slot) => ({ ...slot, entry: byId.get(slot.submissionId) }))
    .filter((x): x is PodiumSlot & { entry: GalleryEntry } => !!x.entry);

  const audienceMeta: {
    place: AudienceRank;
    awardKey: "audience-3" | "audience-2" | "audience-1";
    badge: string;
    accent: string;
    subtitle: string;
    grandReveal: boolean;
  }[] = [
    {
      place: 3,
      awardKey: "audience-3",
      badge: "3RD PLACE · AUDIENCE CHOICE",
      accent: "#f59e0b",
      subtitle: "Bronze Audience Choice",
      grandReveal: false,
    },
    {
      place: 2,
      awardKey: "audience-2",
      badge: "2ND PLACE · AUDIENCE CHOICE",
      accent: "#cbd5e1",
      subtitle: "Silver Audience Choice",
      grandReveal: false,
    },
    {
      place: 1,
      awardKey: "audience-1",
      badge: "1ST PLACE · AUDIENCE CHOICE",
      accent: "#ffd93d",
      subtitle: "Audience Choice Winner!",
      grandReveal: true,
    },
  ];

  const audienceSlides: CeremonySlide[] = [];
  for (const meta of audienceMeta) {
    const slot = podiumItems.find((p) => p.place === meta.place);
    if (slot) {
      audienceSlides.push({
        kind: "winner",
        category: "audience",
        categoryLabel: "AUDIENCE CHOICE",
        awardKey: meta.awardKey,
        place: meta.place,
        badge: meta.badge,
        accent: meta.accent,
        entry: slot.entry,
        votes: slot.votes,
        subtitle: meta.subtitle,
        grandReveal: meta.grandReveal,
      });
    }
  }

  const best = gallery.awards.bestPixelArt ? (byId.get(gallery.awards.bestPixelArt) ?? null) : null;
  const creative = gallery.awards.mostCreative ? (byId.get(gallery.awards.mostCreative) ?? null) : null;

  const jurySlides: CeremonySlide[] = [];
  if (best) {
    jurySlides.push({
      kind: "winner",
      category: "jury",
      categoryLabel: "JURY SELECTED",
      awardKey: "bestPixelArt",
      badge: "JURY SELECTED · BEST ARTWORK",
      accent: "#3ee8ff",
      entry: best,
      subtitle: "Best Pixel Art · Selected by the N7GD Jury",
      grandReveal: true,
    });
  }
  if (creative) {
    jurySlides.push({
      kind: "winner",
      category: "jury",
      categoryLabel: "JURY SELECTED",
      awardKey: "mostCreative",
      badge: "JURY SELECTED · MOST CREATIVE",
      accent: "#ff4fd8",
      entry: creative,
      subtitle: "Most Creative · Selected by the N7GD Jury",
      grandReveal: true,
    });
  }

  const firstAudience = podiumItems.find((p) => p.place === 1) ?? null;

  const finaleWinners: FinaleSlot[] = [
    {
      awardKey: "audience-1",
      categoryLabel: "AUDIENCE CHOICE",
      title: "1st Place Winner",
      badge: "AUDIENCE CHOICE · 1ST",
      accent: "#ffd93d",
      icon: "heart",
      entry: firstAudience?.entry ?? null,
      votes: firstAudience?.votes,
    },
    {
      awardKey: "bestPixelArt",
      categoryLabel: "JURY SELECTED",
      title: "Best Artwork",
      badge: "JURY · BEST ARTWORK",
      accent: "#3ee8ff",
      icon: "star",
      entry: best,
    },
    {
      awardKey: "mostCreative",
      categoryLabel: "JURY SELECTED",
      title: "Most Creative",
      badge: "JURY · MOST CREATIVE",
      accent: "#ff4fd8",
      icon: "star",
      entry: creative,
    },
  ];

  return [
    { kind: "intro" },
    {
      kind: "category",
      category: "audience",
      stepLabel: "CATEGORY 1 OF 2",
      title: "Audience Choice",
      subtitle: "Voted live by the workshop — counting down from 3rd to 1st place!",
      accent: "#ffd93d",
      teasers: [
        { label: "3RD PLACE", accent: "#f59e0b" },
        { label: "2ND PLACE", accent: "#cbd5e1" },
        { label: "1ST PLACE", accent: "#ffd93d" },
      ],
      hasWinners: audienceSlides.length > 0,
    },
    ...audienceSlides,
    {
      kind: "category",
      category: "jury",
      stepLabel: "CATEGORY 2 OF 2",
      title: "Jury Selected",
      subtitle: "Chosen by the N7GD jury for pixel-art craft and standout creativity.",
      accent: "#3ee8ff",
      teasers: [
        { label: "BEST ARTWORK", accent: "#3ee8ff" },
        { label: "MOST CREATIVE", accent: "#ff4fd8" },
      ],
      hasWinners: jurySlides.length > 0,
    },
    ...jurySlides,
    { kind: "finale", winners: finaleWinners },
  ];
}

/**
 * Converts Organizer/Admin overview + live EventState into the GalleryResponse
 * format consumed by `PodiumCeremony`, excluding moderated (hidden) artworks.
 */
export function galleryFromOverview(overview: Overview, state: EventState): GalleryResponse {
  const visible = overview.submissions.filter((s) => !s.hidden);
  const entries: GalleryEntry[] = visible.map((s) => ({
    id: s.id,
    number: s.number,
    title: s.title,
    pseudonym: s.pseudonym,
    category: s.category,
    doc: s.doc,
    before: s.before,
    constraintId: s.constraintId,
    mine: false,
  }));

  const maxVotes = Math.max(0, ...visible.map((s) => s.votes));
  const publicPrize = maxVotes > 0 ? visible.filter((s) => s.votes === maxVotes).map((s) => s.id) : [];

  const podium: PodiumSlot[] = [...visible]
    .filter((s) => s.votes > 0)
    .sort((a, b) => b.votes - a.votes || a.number - b.number)
    .slice(0, 3)
    .map((s, idx) => ({
      place: (idx + 1) as AudienceRank,
      submissionId: s.id,
      votes: s.votes,
    }));

  return {
    entries,
    myVote: null,
    votingOpen: state.votingOpen,
    awards: {
      ...state.awards,
      publicPrize,
      podium,
    },
  };
}
