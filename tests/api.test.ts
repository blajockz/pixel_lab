import test from "node:test";
import assert from "node:assert/strict";
import { emptyDoc } from "@/lib/pixels";

// Minimal browser storage/window shim for testing the client-side mock API in Node.
class MemoryStorage implements Storage {
  private map = new Map<string, string>();
  get length() {
    return this.map.size;
  }
  clear() {
    this.map.clear();
  }
  getItem(k: string) {
    return this.map.has(k) ? this.map.get(k)! : null;
  }
  key(i: number) {
    return [...this.map.keys()][i] ?? null;
  }
  removeItem(k: string) {
    this.map.delete(k);
  }
  setItem(k: string, v: string) {
    this.map.set(k, String(v));
  }
}

const storage = new MemoryStorage();
const g = globalThis as unknown as Record<string, unknown>;
g.localStorage = storage;
g.window = new EventTarget();
g.BroadcastChannel = undefined;
Object.defineProperty(globalThis, "navigator", { value: { onLine: true }, configurable: true });

const api = await import("@/lib/api");

test("api: full workflow — register, check-in, profile, draft, submit, gallery, vote, awards", async () => {
  storage.clear();

  await assert.rejects(() => api.adminSignIn("000000"), /Wrong PIN/);
  await api.adminSignIn("561789");
  assert.equal(api.isAdminSignedIn(), true);
  assert.equal(api.isOrganizerSignedIn(), true);

  const r1 = await api.register({
    fullName: "Alice Alpha",
    phone: "06 11 22 33 44",
    field: "CS",
    academicYear: "3rd year",
    affiliation: "intern",
    school: "",
  });
  assert.equal(r1.firstName, "Alice");

  await assert.rejects(
    () =>
      api.register({
        fullName: "Alice Clone",
        phone: "+212 06 11 22 33 44",
        field: "CS",
        academicYear: "3rd year",
        affiliation: "intern",
        school: "",
      }),
    /already registered/,
  );

  await api.register({
    fullName: "Bob Beta",
    phone: "+212 6 55 66 77 88",
    field: "Design",
    academicYear: "Master",
    affiliation: "extern",
    school: "ENSIAS",
  });

  await assert.rejects(() => api.access("06 99 99 99 99"), /not registered/);

  const p1 = await api.access("00212611223344");
  assert.ok(p1.sessionCode.startsWith("PL-"));
  await api.updateProfile({ pseudonym: "AliceArt", category: "objects" });

  const doc1 = emptyDoc(32);
  doc1.colors = ["#ff0000"];
  doc1.data[0] = 1;
  await api.saveDraft({ doc: doc1, updatedAt: Date.now() });
  await assert.rejects(() => api.submit("Red Pixel", doc1), /Submissions are closed/);

  api.patchState({ submissionsOpen: true });
  const vBeforeSubmit = api.readLiveState().version;
  const sub1 = await api.submit("Red Pixel", doc1);
  assert.equal(sub1.number, 1);
  assert.ok(api.readLiveState().version > vBeforeSubmit);

  const sub1b = await api.submit("Red Pixel v2", doc1);
  assert.equal(sub1b.number, 1);

  await api.access("06 55 66 77 88");
  await api.updateProfile({ pseudonym: "BobArt", category: "moroccan" });
  const sub2 = await api.submit("Blue Pixel", doc1);
  assert.equal(sub2.number, 2);

  api.adminSignOut();
  await assert.rejects(() => api.getGallery(false), /gallery is not open/i);

  await api.organizerSignIn("945610");
  api.patchState({ galleryOpen: true, votingOpen: true });
  const gBob = await api.getGallery(false);
  assert.equal(gBob.entries.length, 2);
  assert.equal(gBob.entries[1].mine, true);

  await assert.rejects(() => api.vote(sub2.id), /cannot vote for your own/i);
  const vRes = await api.vote(sub1.id);
  assert.equal(vRes.myVote, sub1.id);

  api.patchState({ awards: { bestPixelArt: sub1.id, revealed: true } });
  const gRevealed = await api.getGallery(false);
  assert.deepEqual(gRevealed.awards.publicPrize, [sub1.id]);
  assert.equal(gRevealed.awards.bestPixelArt, sub1.id);
});

test("api: moderation, maintenance mode, blocking, presence and draft clearing", async () => {
  storage.clear();
  await api.adminSignIn("561789");
  await api.register({
    fullName: "Test User",
    phone: "0612345678",
    field: "CS",
    academicYear: "1st year",
    affiliation: "intern",
    school: "",
  });
  const p = await api.access("0612345678");
  await api.updateProfile({ pseudonym: "Tester", category: "objects" });

  // Hiding an awarded submission clears its award and rejects re-awarding while hidden
  api.patchState({ submissionsOpen: true, galleryOpen: true });
  const doc = emptyDoc(32);
  doc.colors = ["#123456"];
  doc.data[0] = 1;
  const sub = await api.submit("Art One", doc);
  api.patchState({ awards: { bestPixelArt: sub.id, revealed: true } });
  api.adminUpdateSubmission(sub.id, { hidden: true });
  assert.equal(api.readLiveState().awards.bestPixelArt, null);
  assert.throws(() => api.patchState({ awards: { bestPixelArt: sub.id } }), /hidden/i);

  // Admin clear draft prevents older local drafts from resurrecting
  const now = Date.now();
  await api.saveDraft({ doc, updatedAt: now });
  api.adminClearDraft(p.id);
  await api.saveDraft({ doc, updatedAt: now - 100 });
  assert.equal((await api.getMe())?.draft, null);

  // Maintenance mode blocks updateProfile
  api.adminUpdatePlatform({ maintenance: { on: true } });
  await assert.rejects(() => api.updateProfile({ pseudonym: "DuringMaint" }), /paused/i);
  api.adminUpdatePlatform({ maintenance: { on: false } });

  // Blocking bumps state version
  const snap = api.getAdminSnapshot();
  const vBeforeBlock = api.readLiveState().version;
  api.adminSetBlocked(snap.registrations[0].id, true);
  assert.ok(api.readLiveState().version > vBeforeBlock);

  // Online count in getOverview excludes deleted participants
  storage.setItem("pixellab:presence", JSON.stringify({ [p.id]: Date.now() }));
  api.adminDeleteParticipant(p.id);
  const ov = await api.getOverview();
  const snapAfter = api.getAdminSnapshot();
  assert.equal(ov.online, 0);
  assert.equal(ov.online, snapAfter.online);
});

test("api: admin CRUD, PINs, backup/restore validation and offline drafts", async () => {
  storage.clear();
  await api.adminSignIn("561789");

  await api.adminSaveRegistration(null, {
    fullName: "Nadia Ben",
    phone: "07 00 11 22 33",
    field: "Art",
    academicYear: "2nd year",
    affiliation: "intern",
    school: "",
  });
  let snap = api.getAdminSnapshot();
  const regId = snap.registrations[0].id;
  await api.adminSaveRegistration(regId, {
    fullName: "Nadia Benali",
    phone: "07 00 11 22 33",
    field: "Art",
    academicYear: "3rd year",
    affiliation: "extern",
    school: "INBA",
  });
  snap = api.getAdminSnapshot();
  assert.equal(snap.registrations[0].school, "INBA");

  assert.throws(() => api.adminUpdatePlatform({ categories: [] }), /at least one category/i);
  api.adminUpdatePlatform({ categories: ["moroccan"] });
  assert.deepEqual(api.readLiveState().categories, ["moroccan"]);

  assert.throws(() => api.adminSetOrganizerPin("12"), /4 to 10 digits/i);
  api.adminSetOrganizerPin("123456");
  api.adminSignOut();
  await assert.rejects(() => api.organizerSignIn("945610"), /Wrong PIN/);
  await api.organizerSignIn("123456");
  assert.equal(api.isOrganizerSignedIn(), true);

  await api.adminSignIn("561789");
  api.adminSignOutHosts();
  api.adminSignOut();
  assert.equal(api.isOrganizerSignedIn(), false);

  await api.adminSignIn("561789");
  const backup = api.adminExport();
  api.adminResetAll();
  assert.equal(api.getAdminSnapshot().registrations.length, 0);
  api.adminImport(backup);
  assert.equal(api.getAdminSnapshot().registrations.length, 1);

  assert.throws(() => api.adminImport("not json"), /not a valid backup/i);
  assert.throws(
    () =>
      api.adminImport(
        JSON.stringify({
          app: "pixel-lab",
          data: { registrations: [], participants: [], state: api.initialState(), submissions: "bad" },
        }),
      ),
    /backup/i,
  );

  // Offline saveDraft returns status 0
  await api.access("07 00 11 22 33");
  const d1 = emptyDoc(32);
  d1.colors = ["#111111"];
  d1.data[0] = 1;
  Object.defineProperty(globalThis, "navigator", { value: { onLine: false }, configurable: true });
  await assert.rejects(
    () => api.saveDraft({ doc: d1, updatedAt: Date.now() }),
    (e: unknown) => e instanceof api.ApiError && e.status === 0,
  );
  Object.defineProperty(globalThis, "navigator", { value: { onLine: true }, configurable: true });
});
