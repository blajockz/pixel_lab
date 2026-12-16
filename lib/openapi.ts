// Essential navigation map and OpenAPI 3.0.3 specification for Pixel Lab.
// Served as JSON at GET /api/openapi and rendered interactively at /docs.
import { ACADEMIC_YEARS } from "./validate";
import { CATEGORIES, CONSTRAINTS } from "./catalog";
import { FEEDBACK } from "./feedback";

export type EssentialPage = {
  path: string;
  alias?: string;
  label: string;
  role: "Public" | "Participant" | "Organizer" | "Admin";
  summary: string;
  apis: string[];
};

/** Single source of truth for essential app routes shown on /docs. */
export const ESSENTIAL_PAGES: EssentialPage[] = [
  {
    path: "/",
    label: "Home",
    role: "Public",
    summary: "Workshop splash & landing entry point.",
    apis: ["GET /api/live"],
  },
  {
    path: "/register",
    label: "Registration Desk",
    role: "Public",
    summary: "Welcome-desk registration form (registers a phone number for check-in).",
    apis: ["POST /api/register", "GET /api/live"],
  },
  {
    path: "/access",
    label: "Participant Check-in",
    role: "Participant",
    summary: "Phone check-in to open a participant session cookie (redirects to Studio / Gallery).",
    apis: ["POST /api/access", "GET /api/me", "PATCH /api/me", "DELETE /api/me"],
  },
  {
    path: "/organizer",
    alias: "/organiser",
    label: "Organizer & Speaker Panel",
    role: "Organizer",
    summary: "PIN-protected live controls: challenge timer, surprise constraint, switches, speaker guide & jury awards.",
    apis: ["POST /api/team/session", "GET /api/host/overview", "PATCH /api/host/state"],
  },
  {
    path: "/admin",
    label: "Administrator Dashboard",
    role: "Admin",
    summary: "PIN-protected full control: registrations, moderation, platform modes, PINs, IP bans, backups & feedback.",
    apis: ["POST /api/team/session", "GET /api/admin/snapshot", "POST /api/admin/{action}", "GET /api/admin/export", "POST /api/admin/import"],
  },
  {
    path: "/qr",
    label: "Feedback QR Code",
    role: "Public",
    summary: "Projector / printable QR code screen directing attendees to /feedback.",
    apis: [],
  },
  {
    path: "/feedback",
    label: "Visitor Feedback",
    role: "Public",
    summary: "Public feedback form (1–5 star rating, comment, optional name and up to 3 photos).",
    apis: ["POST /api/feedback", "GET /api/admin/feedback", "GET /api/admin/feedback/{id}/{n}"],
  },
];

const jsonContent = (schema: Record<string, unknown>, example?: unknown) => ({
  "application/json": {
    schema,
    ...(example !== undefined ? { example } : {}),
  },
});

const errRef = { $ref: "#/components/schemas/ApiError" };

const errorResponse = (description: string) => ({
  description,
  content: jsonContent(errRef),
});

export function buildOpenApiSpec(serverUrl = "") {
  const categoryIds = CATEGORIES.map((c) => c.id);
  const constraintIds = CONSTRAINTS.map((c) => c.id);

  return {
    openapi: "3.0.3",
    info: {
      title: "Pixel Lab API",
      version: "1.0.0",
      description: [
        "Essential API & navigation reference for **Pixel Lab** testers.",
        "",
        "### Authentication (Same-Origin Cookies)",
        "- **Participant endpoints** use the `HttpOnly` cookie set by `POST /api/access`.",
        "- **Organizer & Admin endpoints** use the `HttpOnly` cookie set by `POST /api/team/session`.",
        "- Sign in directly from Swagger UI using **Try it out** on `/api/access` or `/api/team/session`; subsequent same-origin requests automatically carry your session cookie.",
        "",
        "### Essential Pages",
        ...ESSENTIAL_PAGES.map(
          (p) => `- \`${p.path}\`${p.alias ? ` (alias \`${p.alias}\`)` : ""} — **${p.label}** (${p.role}): ${p.summary}`,
        ),
      ].join("\n"),
    },
    servers: [{ url: serverUrl || "/", description: "Current server" }],
    tags: [
      { name: "Home & Live (/)", description: "Live event state polling and server clock sync used across all pages." },
      { name: "Registration (/register)", description: "Welcome desk participant registration." },
      { name: "Access (/access)", description: "Participant phone check-in and profile session endpoints." },
      { name: "Organizer (/organizer)", description: "Team PIN authentication, live overview, and host event controls." },
      { name: "Admin (/admin)", description: "Administrator snapshot, actions, and backup export/restore." },
      { name: "Feedback & QR (/qr, /feedback)", description: "Public visitor feedback submission and admin review/photos." },
    ],
    components: {
      securitySchemes: {
        participantCookie: {
          type: "apiKey",
          in: "cookie",
          name: "pl_sid",
          description: "HttpOnly participant session cookie (`__Host-pl_sid` over HTTPS), obtained via `POST /api/access`.",
        },
        teamCookie: {
          type: "apiKey",
          in: "cookie",
          name: "pl_team",
          description: "HttpOnly host/admin session cookie (`__Host-pl_team` over HTTPS), obtained via `POST /api/team/session`.",
        },
      },
      schemas: {
        ApiError: {
          type: "object",
          required: ["error"],
          properties: {
            error: { type: "string", example: "Invalid request." },
            fields: { type: "object", additionalProperties: { type: "string" } },
            retryAfter: { type: "integer", description: "Seconds to wait before retrying (HTTP 429 / 403 ban)." },
          },
        },
        OkResponse: {
          type: "object",
          required: ["ok"],
          properties: { ok: { type: "boolean", example: true } },
        },
        EventState: {
          type: "object",
          properties: {
            version: { type: "integer", example: 12 },
            challenge: {
              type: "object",
              properties: {
                status: { type: "string", enum: ["not-started", "running", "ended"] },
                startedAt: { type: "integer", nullable: true },
                durationMin: { type: "integer", minimum: 5, maximum: 120 },
              },
            },
            constraint: {
              type: "object",
              nullable: true,
              properties: {
                id: { type: "string", enum: constraintIds },
                announcementId: { type: "string", format: "uuid" },
                announcedAt: { type: "integer" },
              },
            },
            submissionsOpen: { type: "boolean" },
            galleryOpen: { type: "boolean" },
            votingOpen: { type: "boolean" },
            guide: {
              type: "object",
              properties: {
                active: { type: "boolean" },
                color: { type: "string", enum: ["cyan", "magenta"] },
                opacity: { type: "number", minimum: 0.05, maximum: 0.9 },
                doc: { type: "object", nullable: true },
              },
            },
            awards: {
              type: "object",
              properties: {
                bestPixelArt: { type: "string", format: "uuid", nullable: true },
                mostCreative: { type: "string", format: "uuid", nullable: true },
                revealed: { type: "boolean" },
              },
            },
            announcement: {
              type: "object",
              nullable: true,
              properties: {
                id: { type: "string" },
                text: { type: "string" },
                at: { type: "integer" },
              },
            },
            maintenance: {
              type: "object",
              properties: {
                on: { type: "boolean" },
                message: { type: "string" },
              },
            },
            categories: { type: "array", items: { type: "string", enum: categoryIds } },
            registrationOpen: { type: "boolean" },
            checkInOpen: { type: "boolean" },
          },
        },
        ParticipantView: {
          type: "object",
          properties: {
            id: { type: "string", format: "uuid" },
            sessionCode: { type: "string", example: "PL-7K9M" },
            pseudonym: { type: "string", nullable: true, example: "Pixel Amina" },
            category: { type: "string", enum: categoryIds, nullable: true },
          },
        },
        RegistrationInput: {
          type: "object",
          required: ["fullName", "phone", "field", "academicYear", "affiliation"],
          properties: {
            fullName: { type: "string", minLength: 3, maxLength: 80, example: "Amina Bennani" },
            phone: { type: "string", pattern: "^0[67]\\d{8}$", minLength: 10, maxLength: 10, example: "0612345678", description: "10-digit phone number starting with 06 or 07." },
            field: { type: "string", minLength: 2, maxLength: 80, example: "Computer Science" },
            academicYear: { type: "string", enum: ACADEMIC_YEARS, example: "2nd year" },
            affiliation: { type: "string", enum: ["intern", "extern"], example: "intern" },
            school: { type: "string", nullable: true, maxLength: 120, description: "Required when affiliation is extern.", example: null },
          },
        },
        StatePatch: {
          type: "object",
          properties: {
            challenge: {
              type: "object",
              properties: {
                action: { type: "string", enum: ["start", "end", "reset"] },
                durationMin: { type: "integer", minimum: 5, maximum: 120 },
              },
            },
            constraint: { type: "string", enum: constraintIds, nullable: true },
            submissionsOpen: { type: "boolean" },
            galleryOpen: { type: "boolean" },
            votingOpen: { type: "boolean" },
            guide: {
              type: "object",
              properties: {
                active: { type: "boolean" },
                color: { type: "string", enum: ["cyan", "magenta"] },
                opacity: { type: "number", minimum: 0.05, maximum: 0.9 },
                doc: { type: "object", nullable: true },
              },
            },
            awards: {
              type: "object",
              properties: {
                bestPixelArt: { type: "string", format: "uuid", nullable: true },
                mostCreative: { type: "string", format: "uuid", nullable: true },
                revealed: { type: "boolean" },
              },
            },
          },
        },
        FeedbackInput: {
          type: "object",
          required: ["rating", "comment"],
          properties: {
            fullName: { type: "string", maxLength: FEEDBACK.nameMax, example: "Youssef" },
            rating: { type: "integer", minimum: 1, maximum: 5, example: 5 },
            comment: { type: "string", minLength: FEEDBACK.commentMin, maxLength: FEEDBACK.commentMax, example: "Great workshop and fun surprise constraint!" },
            images: {
              type: "array",
              maxItems: FEEDBACK.maxImages,
              description: `Up to ${FEEDBACK.maxImages} base64-encoded JPEG/PNG/WebP photos (max ${Math.round(FEEDBACK.uploadMaxBytes / 1024)} KB each).`,
              items: {
                type: "object",
                required: ["type", "data"],
                properties: {
                  type: { type: "string", enum: [...FEEDBACK.imageTypes] },
                  data: { type: "string", format: "byte" },
                },
              },
            },
          },
        },
        FeedbackItem: {
          type: "object",
          properties: {
            id: { type: "string", format: "uuid" },
            fullName: { type: "string", nullable: true },
            rating: { type: "integer", minimum: 1, maximum: 5 },
            comment: { type: "string" },
            images: { type: "integer", minimum: 0, maximum: FEEDBACK.maxImages },
            createdAt: { type: "string", format: "date-time" },
          },
        },
      },
    },
    paths: {
      // ---------------------------------------------------------------- Home & Live (/)
      "/api/live": {
        get: {
          tags: ["Home & Live (/)"],
          summary: "Poll live event state and server clock",
          description: "Returns the full `EventState`, or `{ now, unchanged: true }` when `?v` matches the current `state.version`. Also updates participant presence when a valid participant cookie is present.",
          parameters: [
            {
              name: "v",
              in: "query",
              required: false,
              schema: { type: "integer", minimum: 0 },
              description: "Last seen `state.version`. Omit on first load.",
            },
          ],
          responses: {
            "200": {
              description: "Current state or unchanged marker",
              content: jsonContent({
                oneOf: [
                  {
                    type: "object",
                    required: ["now", "state"],
                    properties: {
                      now: { type: "integer", example: 1796650000000 },
                      state: { $ref: "#/components/schemas/EventState" },
                    },
                  },
                  {
                    type: "object",
                    required: ["now", "unchanged"],
                    properties: {
                      now: { type: "integer", example: 1796650000000 },
                      unchanged: { type: "boolean", enum: [true] },
                    },
                  },
                ],
              }),
            },
            "429": errorResponse("Rate limited"),
          },
        },
      },

      // ---------------------------------------------------------------- Registration (/register)
      "/api/register": {
        post: {
          tags: ["Registration (/register)"],
          summary: "Register a participant at the welcome desk",
          description: "Stores a participant registration so their phone number can check in on `/access`. Refused with `403` when registration is closed or `409` if the phone number is already registered.",
          requestBody: {
            required: true,
            content: jsonContent({ $ref: "#/components/schemas/RegistrationInput" }),
          },
          responses: {
            "200": {
              description: "Registered successfully",
              content: jsonContent({ type: "object", properties: { firstName: { type: "string", example: "Amina" } } }),
            },
            "400": errorResponse("Validation error (includes per-field `fields` map)"),
            "403": errorResponse("Registration closed"),
            "409": errorResponse("Phone number already registered"),
            "429": errorResponse("Rate limited"),
          },
        },
      },

      // ---------------------------------------------------------------- Access (/access)
      "/api/access": {
        post: {
          tags: ["Access (/access)"],
          summary: "Check in with a registered phone number",
          description: "Validates that the phone number is registered and not blocked, creates the participant record if needed, and sets an `HttpOnly` participant session cookie.",
          requestBody: {
            required: true,
            content: jsonContent({
              type: "object",
              required: ["phone"],
              properties: { phone: { type: "string", pattern: "^0[67]\\d{8}$", minLength: 10, maxLength: 10, example: "0612345678" } },
            }),
          },
          responses: {
            "200": {
              description: "Session opened (Set-Cookie issued)",
              content: jsonContent({ $ref: "#/components/schemas/ParticipantView" }),
            },
            "400": errorResponse("Invalid phone number"),
            "403": errorResponse("Check-in closed or registration blocked"),
            "404": errorResponse("Phone number not registered"),
            "429": errorResponse("Too many check-in attempts"),
            "503": errorResponse("Maintenance mode active"),
          },
        },
      },

      "/api/me": {
        get: {
          tags: ["Access (/access)"],
          summary: "Get signed-in participant profile, draft and submission",
          security: [{ participantCookie: [] }],
          responses: {
            "200": {
              description: "Current participant state",
              content: jsonContent({
                type: "object",
                properties: {
                  participant: { $ref: "#/components/schemas/ParticipantView" },
                  draft: { type: "object", nullable: true },
                  draftClearedAt: { type: "integer" },
                  submission: { type: "object", nullable: true },
                },
              }),
            },
            "401": errorResponse("Not signed in, session revoked, or blocked"),
          },
        },
        patch: {
          tags: ["Access (/access)"],
          summary: "Update participant pseudonym and/or category",
          security: [{ participantCookie: [] }],
          requestBody: {
            required: true,
            content: jsonContent({
              type: "object",
              properties: {
                pseudonym: { type: "string", minLength: 2, maxLength: 20, example: "Pixel Amina" },
                category: { type: "string", enum: categoryIds, example: "objects" },
              },
            }),
          },
          responses: {
            "200": {
              description: "Updated participant profile",
              content: jsonContent({ $ref: "#/components/schemas/ParticipantView" }),
            },
            "400": errorResponse("Invalid pseudonym or category"),
            "401": errorResponse("Not signed in"),
            "403": errorResponse("Category not offered"),
            "503": errorResponse("Maintenance mode active"),
          },
        },
        delete: {
          tags: ["Access (/access)"],
          summary: "Sign out participant on this device",
          security: [{ participantCookie: [] }],
          responses: {
            "200": { description: "Signed out and cookie cleared", content: jsonContent({ $ref: "#/components/schemas/OkResponse" }) },
          },
        },
      },

      // ---------------------------------------------------------------- Organizer (/organizer)
      "/api/team/session": {
        get: {
          tags: ["Organizer (/organizer)", "Admin (/admin)"],
          summary: "Check current team session role",
          responses: {
            "200": {
              description: "Active team role or null",
              content: jsonContent({
                type: "object",
                properties: { role: { type: "string", enum: ["host", "admin"], nullable: true } },
              }),
            },
          },
        },
        post: {
          tags: ["Organizer (/organizer)", "Admin (/admin)"],
          summary: "Sign in as Organizer (host) or Administrator (admin) with PIN",
          description: "Verifies the PIN via bcrypt in Postgres and sets an `HttpOnly` team session cookie. Administrators inherit all Organizer/Host permissions.",
          requestBody: {
            required: true,
            content: jsonContent({
              type: "object",
              required: ["role", "pin"],
              properties: {
                role: { type: "string", enum: ["host", "admin"], example: "host" },
                pin: { type: "string", example: "<your PIN>" },
              },
            }),
          },
          responses: {
            "200": {
              description: "Team session opened (Set-Cookie issued)",
              content: jsonContent({ type: "object", properties: { role: { type: "string", enum: ["host", "admin"] } } }),
            },
            "401": errorResponse("Wrong PIN"),
            "429": errorResponse("Too many wrong PIN attempts from this IP"),
          },
        },
        delete: {
          tags: ["Organizer (/organizer)", "Admin (/admin)"],
          summary: "Sign out team session",
          security: [{ teamCookie: [] }],
          responses: {
            "200": { description: "Revoked and cookie cleared", content: jsonContent({ $ref: "#/components/schemas/OkResponse" }) },
          },
        },
      },

      "/api/host/overview": {
        get: {
          tags: ["Organizer (/organizer)"],
          summary: "Live organizer counters and artworks overview",
          security: [{ teamCookie: [] }],
          responses: {
            "200": {
              description: "Counts and submitted artworks (pseudonyms only, no PII)",
              content: jsonContent({
                type: "object",
                properties: {
                  registrations: { type: "integer" },
                  participants: { type: "integer" },
                  online: { type: "integer" },
                  byCategory: { type: "object", additionalProperties: { type: "integer" } },
                  votesCast: { type: "integer" },
                  submissions: { type: "array", items: { type: "object" } },
                },
              }),
            },
            "401": errorResponse("Organizer or admin session required"),
          },
        },
      },

      "/api/host/state": {
        patch: {
          tags: ["Organizer (/organizer)"],
          summary: "Update live event controls (challenge, constraint, switches, guide, awards)",
          security: [{ teamCookie: [] }],
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/StatePatch" },
                examples: {
                  startChallenge: {
                    summary: "Start 40-min challenge",
                    value: { challenge: { action: "start", durationMin: 40 } },
                  },
                  announceConstraint: {
                    summary: "Announce surprise constraint",
                    value: { constraint: "max-3" },
                  },
                  openSwitches: {
                    summary: "Open submissions / gallery / voting",
                    value: { submissionsOpen: true, galleryOpen: false, votingOpen: false },
                  },
                },
              },
            },
          },
          responses: {
            "200": {
              description: "Updated live EventState",
              content: jsonContent({ $ref: "#/components/schemas/EventState" }),
            },
            "400": errorResponse("Invalid patch or hidden artwork awarded"),
            "401": errorResponse("Organizer or admin session required"),
            "404": errorResponse("Award target artwork not found"),
          },
        },
      },

      // ---------------------------------------------------------------- Admin (/admin)
      "/api/admin/snapshot": {
        get: {
          tags: ["Admin (/admin)"],
          summary: "Get full administrator dashboard snapshot",
          security: [{ teamCookie: [] }],
          responses: {
            "200": {
              description: "Full state, registrations, participants, submissions, votes, audit log, security bans/events, and feedbackCount",
              content: jsonContent({
                type: "object",
                properties: {
                  state: { $ref: "#/components/schemas/EventState" },
                  online: { type: "integer" },
                  registrations: { type: "array", items: { type: "object" } },
                  participants: { type: "array", items: { type: "object" } },
                  submissions: { type: "array", items: { type: "object" } },
                  votes: { type: "array", items: { type: "object" } },
                  audit: { type: "array", items: { type: "object" } },
                  security: { type: "object" },
                  feedbackCount: { type: "integer" },
                },
              }),
            },
            "401": errorResponse("Administrator session required"),
          },
        },
      },

      "/api/admin/{action}": {
        post: {
          tags: ["Admin (/admin)"],
          summary: "Run an administrator action",
          description:
            "Supported actions: `update-platform`, `announce`, `save-registration`, `delete-registration`, `set-blocked`, `update-participant`, `sign-out-participant`, `clear-draft`, `delete-participant`, `update-submission`, `delete-submission`, `delete-vote`, `reset-votes`, `set-host-pin`, `set-admin-pin`, `sign-out-hosts`, `reset-event`, `reset-all`, `clear-log`, `ban-user`, `unban-user`, `unban-ip`, `delete-feedback`, `clear-feedback`.",
          security: [{ teamCookie: [] }],
          parameters: [
            {
              name: "action",
              in: "path",
              required: true,
              schema: {
                type: "string",
                enum: [
                  "update-platform",
                  "announce",
                  "save-registration",
                  "delete-registration",
                  "set-blocked",
                  "update-participant",
                  "sign-out-participant",
                  "clear-draft",
                  "delete-participant",
                  "update-submission",
                  "delete-submission",
                  "delete-vote",
                  "reset-votes",
                  "set-host-pin",
                  "set-admin-pin",
                  "sign-out-hosts",
                  "reset-event",
                  "reset-all",
                  "clear-log",
                  "ban-user",
                  "unban-user",
                  "unban-ip",
                  "delete-feedback",
                  "clear-feedback",
                ],
              },
            },
          ],
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: { type: "object" },
                examples: {
                  updatePlatform: {
                    summary: "update-platform: toggle registration/check-in/maintenance",
                    value: { registrationOpen: true, checkInOpen: true, maintenance: { on: false } },
                  },
                  announce: {
                    summary: "announce: broadcast banner message (or null to clear)",
                    value: { text: "10 minutes left! Don't forget to submit." },
                  },
                  setBlocked: {
                    summary: "set-blocked: block or unblock a registration",
                    value: { registrationId: "00000000-0000-0000-0000-000000000000", blocked: true },
                  },
                  setHostPin: {
                    summary: "set-host-pin: rotate organizer PIN (4–10 digits)",
                    value: { pin: "123456" },
                  },
                  setAdminPin: {
                    summary: "set-admin-pin: rotate admin PIN (revokes other admin sessions)",
                    value: { currentPin: "<current PIN>", pin: "<new PIN, 8 to 12 digits>" },
                  },
                  banUser: {
                    summary: "ban-user: block a participant by username and pause their network (unless shared)",
                    value: { participantId: "00000000-0000-4000-8000-000000000000", minutes: 60, reason: "Abusive behaviour" },
                  },
                  emptyBody: {
                    summary: "reset-votes / sign-out-hosts / reset-event / clear-log / clear-feedback",
                    value: {},
                  },
                },
              },
            },
          },
          responses: {
            "200": {
              description: "Action applied (`update-platform` and `announce` also return the updated `state`)",
              content: jsonContent({
                type: "object",
                properties: {
                  ok: { type: "boolean", example: true },
                  state: { $ref: "#/components/schemas/EventState" },
                },
              }),
            },
            "400": errorResponse("Invalid action body"),
            "401": errorResponse("Administrator session required"),
            "404": errorResponse("Unknown action or target record not found"),
            "409": errorResponse("Duplicate phone number (save-registration)"),
          },
        },
      },

      "/api/admin/export": {
        get: {
          tags: ["Admin (/admin)"],
          summary: "Download full event backup (JSON format v3)",
          security: [{ teamCookie: [] }],
          responses: {
            "200": {
              description: "Backup JSON download",
              content: jsonContent({ type: "object" }),
            },
            "401": errorResponse("Administrator session required"),
          },
        },
      },

      "/api/admin/import": {
        post: {
          tags: ["Admin (/admin)"],
          summary: "Restore a backup (replaces current event data)",
          security: [{ teamCookie: [] }],
          requestBody: {
            required: true,
            content: jsonContent({
              type: "object",
              required: ["app", "format"],
              properties: {
                app: { type: "string", enum: ["pixel-lab"] },
                format: { type: "integer", enum: [2, 3] },
              },
            }),
          },
          responses: {
            "200": { description: "Backup restored", content: jsonContent({ $ref: "#/components/schemas/OkResponse" }) },
            "400": errorResponse("Invalid backup file"),
            "401": errorResponse("Administrator session required"),
            "413": errorResponse("Backup exceeds 30 MB limit"),
          },
        },
      },

      // ---------------------------------------------------------------- Feedback & QR (/qr, /feedback)
      "/api/feedback": {
        post: {
          tags: ["Feedback & QR (/qr, /feedback)"],
          summary: "Submit public visitor feedback (from /feedback or /qr)",
          description: "Public endpoint (no login required). Accepts 1–5 star rating, comment, optional name, and up to 3 base64 photos (re-encoded to stripped WebP server-side).",
          requestBody: {
            required: true,
            content: jsonContent({ $ref: "#/components/schemas/FeedbackInput" }),
          },
          responses: {
            "200": { description: "Feedback stored", content: jsonContent({ $ref: "#/components/schemas/OkResponse" }) },
            "400": errorResponse("Validation error or unreadable photo"),
            "413": errorResponse("Payload or photo too large"),
            "429": errorResponse("Rate limited"),
          },
        },
      },

      "/api/admin/feedback": {
        get: {
          tags: ["Feedback & QR (/qr, /feedback)", "Admin (/admin)"],
          summary: "List all feedback entries (newest first)",
          security: [{ teamCookie: [] }],
          responses: {
            "200": {
              description: "Feedback list",
              content: jsonContent({
                type: "object",
                properties: {
                  items: { type: "array", items: { $ref: "#/components/schemas/FeedbackItem" } },
                },
              }),
            },
            "401": errorResponse("Administrator session required"),
          },
        },
      },

      "/api/admin/feedback/{id}/{n}": {
        get: {
          tags: ["Feedback & QR (/qr, /feedback)", "Admin (/admin)"],
          summary: "Fetch one feedback photo (private WebP)",
          security: [{ teamCookie: [] }],
          parameters: [
            { name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } },
            { name: "n", in: "path", required: true, schema: { type: "integer", minimum: 1, maximum: FEEDBACK.maxImages } },
          ],
          responses: {
            "200": {
              description: "WebP image",
              content: { "image/webp": { schema: { type: "string", format: "binary" } } },
            },
            "401": errorResponse("Administrator session required"),
            "404": errorResponse("Photo not found"),
          },
        },
      },
    },
  };
}
