// Multilingual translations (EN / FR / AR) for the Pixel Lab challenge brief,
// categories, surprise constraints, rules, judging criteria, awards, and the
// transition wizard from warm-up/demo to the live competition.
import type { CategoryId, ConstraintId } from "./types";

export type BriefLocale = "en" | "fr" | "ar";

export const BRIEF_LOCALES: {
  id: BriefLocale;
  code: string;
  label: string;
  dir: "ltr" | "rtl";
}[] = [
  { id: "en", code: "EN", label: "English", dir: "ltr" },
  { id: "fr", code: "FR", label: "Français", dir: "ltr" },
  { id: "ar", code: "AR", label: "العربية", dir: "rtl" },
];

export const isRtlLocale = (locale: BriefLocale): boolean => locale === "ar";

export type BriefCopy = {
  dir: "ltr" | "rtl";
  langLabel: string;
  headerButton: string;
  briefTitle: string;
  briefIntro: (durationMin: number) => string;
  durationBadge: (durationMin: number) => string;
  canvasBadge: string;
  rulesHeading: string;
  rules: string[];
  categoriesHeading: string;
  yourCategoryTag: string;
  yourLockedCategoryHeading: string;
  categoriesHiddenNote: string;
  categoryLockedNote: string;
  examplesLabel: string;
  categories: Record<CategoryId, { name: string; description: string; examples: string }>;
  canvasHeading: string;
  canvasSizes: Record<32 | 64, { badge: string; detail: string }>;
  constraintHeading: string;
  constraintLivePrefix: string;
  constraintKinds: Record<"technical" | "creative", string>;
  constraintPending: string;
  constraintModalTitle: string;
  constraintAdaptNote: string;
  constraintCreativeNote: string;
  constraintAccepted: string;
  constraints: Record<ConstraintId, { name: string; instruction: string }>;
  criteriaHeading: string;
  criteria: { name: string; description: string }[];
  awardsHeading: string;
  awards: { name: string; description: string }[];
  setup: {
    stepBadge: string;
    title: string;
    categoryLegend: string;
    canvasLegend: string;
    pickCategoryError: string;
    saveError: string;
    back: string;
    saving: string;
    startDrawing: string;
  };
  competitionModal: {
    stepDemoLabel: string;
    stepCategoryLabel: string;
    demoTitle: string;
    demoIntro: string;
    downloadDemoPng: string;
    downloadedBadge: string;
    savedLocallyNote: string;
    clearAndContinue: string;
    title: string;
    intro: string;
    categoryLegend: string;
    canvasLegend: string;
    lockWarning: string;
    pickCategoryError: string;
    saveError: string;
    later: string;
    saving: string;
    confirm: string;
  };
  demoArchive: {
    headerButton: string;
    title: string;
    subtitle: string;
    savedAtPrefix: string;
    downloadPng: string;
    downloadCard: string;
    restoreToCanvas: string;
    restoreConfirm: string;
    restoredToast: string;
    downloadedToast: string;
    cardDownloadedToast: string;
  };
  close: string;
};

export const BRIEF_COPY: Record<BriefLocale, BriefCopy> = {
  en: {
    dir: "ltr",
    langLabel: "Brief language",
    headerButton: "Brief",
    briefTitle: "Challenge Brief",
    briefIntro: (min) =>
      `Create one original pixel artwork in ${min} minutes. Pick a theme category, build a clear silhouette, and get ready for a surprise twist halfway through!`,
    durationBadge: (min) => `${min} min challenge`,
    canvasBadge: "32×32 or 64×64 px",
    rulesHeading: "Challenge rules",
    rules: [
      "One original artwork, one main subject.",
      "Recommended palette: 4 to 8 colours.",
      "Don't import someone else's illustration or sprite.",
      "A surprise constraint will be announced halfway through!",
    ],
    categoriesHeading: "Categories",
    yourCategoryTag: "Your pick",
    yourLockedCategoryHeading: "Your challenge category",
    categoriesHiddenNote:
      "Categories stay hidden during warm-up and will appear in a pop-up as soon as the admin starts the challenge!",
    categoryLockedNote: "Locked for the rest of the challenge — ask an administrator if you need to change it.",
    examplesLabel: "Ideas:",
    categories: {
      objects: {
        name: "Game items",
        description: "Iconic collectibles, gear, or magical props ready for an RPG inventory.",
        examples: "Potion, sword, key, treasure chest, coin or magic item.",
      },
      characters: {
        name: "Characters",
        description: "Expressive playable heroes, quirky creatures, or memorable game NPCs.",
        examples: "Hero, monster, animal or side character (NPC).",
      },
      moroccan: {
        name: "Moroccan touch",
        description: "Moroccan heritage, craft, or everyday icons reimagined in pixel art.",
        examples: "Teapot, tajine, lantern, traditional door or an everyday object revisited.",
      },
    },
    canvasHeading: "Canvas size",
    canvasSizes: {
      32: { badge: "recommended", detail: "Bold, readable shapes — faster to polish." },
      64: { badge: "more detail", detail: "Extra room for details, 4× more pixels." },
    },
    constraintHeading: "Surprise constraint",
    constraintLivePrefix: "Constraint:",
    constraintKinds: {
      technical: "Editor rule",
      creative: "Creative instruction",
    },
    constraintPending:
      "Halfway through the challenge, a surprise constraint will drop! You won't need to restart — just adapt your drawing. A before-snapshot is saved automatically.",
    constraintModalTitle: "Surprise constraint!",
    constraintAdaptNote:
      "Don't start over: adapt your drawing. A copy of your work before the constraint has been saved for the before/after comparison.",
    constraintCreativeNote: "This is a creative instruction: no tool is locked.",
    constraintAccepted: "Challenge accepted",
    constraints: {
      "one-hue": {
        name: "One colour only",
        instruction: "Your palette is limited to a single hue and its shades.",
      },
      "max-3": {
        name: "3 colours max",
        instruction: "Your artwork may use at most 3 colours. A 4th colour is blocked.",
      },
      warm: {
        name: "Warm colours",
        instruction: "Only the warm palette (reds, oranges, yellows, browns) is available.",
      },
      silhouette: {
        name: "Silhouette only",
        instruction: "One solid colour plus transparency: make the shape tell the story.",
      },
      symmetry: {
        name: "Symmetry",
        instruction: "Mirror drawing is switched on: everything you draw is reflected.",
      },
      legs: {
        name: "Give it legs",
        instruction: "Add legs to your subject, whatever it is.",
      },
      "hidden-power": {
        name: "Hidden power",
        instruction: "Show a special ability visually.",
      },
      "moroccan-magic": {
        name: "Moroccan magic",
        instruction: "Add a fantastic Moroccan reference to your artwork.",
      },
    },
    criteriaHeading: "Judging criteria",
    criteria: [
      { name: "Readability", description: "Recognisable at small size (1× preview)?" },
      { name: "Palette", description: "Colours used harmoniously and consistently?" },
      { name: "Creativity", description: "Original idea or visual treatment?" },
      { name: "Constraint", description: "Surprise constraint integrated thoughtfully?" },
    ],
    awardsHeading: "3 Winner Awards",
    awards: [
      { name: "Audience Choice", description: "Voted live by all participants in the gallery." },
      { name: "Best Artwork", description: "Jury pick for pixel-art craft & readability." },
      { name: "Most Creative", description: "Jury pick for the boldest idea & twist." },
    ],
    setup: {
      stepBadge: "Step 2/2",
      title: "Pick your challenge",
      categoryLegend: "Category",
      canvasLegend: "Canvas size",
      pickCategoryError: "Pick a category to continue.",
      saveError: "Could not save. Try again.",
      back: "Back",
      saving: "Saving…",
      startDrawing: "Start drawing",
    },
    competitionModal: {
      stepDemoLabel: "1. Save demo art",
      stepCategoryLabel: "2. Choose category",
      demoTitle: "Challenge starting! Save your demo art",
      demoIntro:
        "Warm-up is over and the competition is about to begin! Your demo drawing has been saved on this device so you can come back to it anytime. Download a copy if you like, then clear your canvas to enter the competition.",
      downloadDemoPng: "Download my demo art (PNG)",
      downloadedBadge: "Downloaded!",
      savedLocallyNote: "Saved safely on this device — reopen or download it anytime from the \"Demo art\" button in the top bar.",
      clearAndContinue: "Clear canvas & choose category →",
      title: "Competition started! Pick your category",
      intro:
        "Your canvas is fresh and ready! Choose the category you want to compete in — each one unlocks its own tools, palette, and trace guides.",
      categoryLegend: "Choose your category",
      canvasLegend: "Canvas size",
      lockWarning:
        "Choose carefully: your category stays locked for the rest of the challenge (only an administrator can change it).",
      pickCategoryError: "Pick a category to join the competition.",
      saveError: "Could not save your category. Try again.",
      later: "Later",
      saving: "Saving…",
      confirm: "Start the competition",
    },
    demoArchive: {
      headerButton: "Demo art",
      title: "Your saved demo art",
      subtitle: "Saved automatically when the competition started. Download it anytime or load it back onto your canvas.",
      savedAtPrefix: "Saved",
      downloadPng: "Download PNG",
      downloadCard: "Collector Card",
      restoreToCanvas: "Load back onto canvas",
      restoreConfirm: "Replace your current canvas with your saved demo art? (You can undo with Ctrl+Z.)",
      restoredToast: "Demo art restored onto your canvas (press Ctrl+Z to undo).",
      downloadedToast: "Demo art PNG downloaded!",
      cardDownloadedToast: "Demo Collector Card downloaded!",
    },
    close: "Got it",
  },

  fr: {
    dir: "ltr",
    langLabel: "Langue du brief",
    headerButton: "Brief",
    briefTitle: "Brief du défi",
    briefIntro: (min) =>
      `Créez une œuvre originale en pixel art en ${min} minutes. Choisissez une catégorie, soignez la silhouette et préparez-vous à une contrainte surprise à mi-parcours !`,
    durationBadge: (min) => `Défi de ${min} min`,
    canvasBadge: "Toile 32×32 ou 64×64 px",
    rulesHeading: "Règles du défi",
    rules: [
      "Une seule création originale, avec un sujet principal.",
      "Palette recommandée : 4 à 8 couleurs.",
      "N'importez pas l'illustration ou le sprite de quelqu'un d'autre.",
      "Une contrainte surprise sera annoncée à mi-parcours !",
    ],
    categoriesHeading: "Catégories",
    yourCategoryTag: "Votre choix",
    yourLockedCategoryHeading: "Votre catégorie pour le défi",
    categoriesHiddenNote:
      "Les catégories restent masquées pendant l'échauffement et apparaîtront dans une fenêtre pop-up dès le lancement du défi par l'administrateur !",
    categoryLockedNote: "Verrouillée pour tout le défi — demandez à un administrateur si vous devez la modifier.",
    examplesLabel: "Idées :",
    categories: {
      objects: {
        name: "Objets de jeu",
        description: "Objets, équipements ou reliques magiques prêts pour un inventaire de jeu vidéo.",
        examples: "Potion, épée, clé, coffre au trésor, pièce ou objet magique.",
      },
      characters: {
        name: "Personnages",
        description: "Héros jouables, créatures originales ou personnages secondaires pleins de vie.",
        examples: "Héros, monstre, animal ou personnage secondaire (PNJ).",
      },
      moroccan: {
        name: "Touche marocaine",
        description: "Éléments de la culture et du patrimoine marocain revisités en pixel art.",
        examples: "Théière, tajine, lanterne, porte traditionnelle ou objet du quotidien revisité.",
      },
    },
    canvasHeading: "Taille de la toile",
    canvasSizes: {
      32: { badge: "recommandé", detail: "Formes lisibles, plus rapide à finaliser." },
      64: { badge: "plus de détails", detail: "Plus d'espace pour les détails, 4× plus de pixels." },
    },
    constraintHeading: "Contrainte surprise",
    constraintLivePrefix: "Contrainte :",
    constraintKinds: {
      technical: "Règle éditeur",
      creative: "Consigne créative",
    },
    constraintPending:
      "À mi-parcours, une contrainte surprise sera annoncée ! Ne recommencez pas à zéro : adaptez votre dessin. Une copie « avant » est enregistrée automatiquement.",
    constraintModalTitle: "Contrainte surprise !",
    constraintAdaptNote:
      "Ne recommencez pas : adaptez votre dessin. Une copie de votre création avant la contrainte a été enregistrée pour la comparaison avant / après.",
    constraintCreativeNote: "Il s'agit d'une consigne créative : aucun outil n'est bloqué.",
    constraintAccepted: "Défi relevé",
    constraints: {
      "one-hue": {
        name: "Une seule couleur",
        instruction: "Votre palette est limitée à une seule teinte et ses nuances.",
      },
      "max-3": {
        name: "Maximum 3 couleurs",
        instruction: "Votre création peut utiliser au maximum 3 couleurs. Une 4ᵉ couleur est bloquée.",
      },
      warm: {
        name: "Couleurs chaudes",
        instruction: "Seule la palette de couleurs chaudes (rouges, oranges, jaunes, bruns) est disponible.",
      },
      silhouette: {
        name: "Silhouette uniquement",
        instruction: "Une seule couleur pleine et la transparence : laissez la forme raconter l'histoire.",
      },
      symmetry: {
        name: "Symétrie",
        instruction: "Le dessin miroir est activé : tout ce que vous dessinez est reflété.",
      },
      legs: {
        name: "Donne-lui des jambes",
        instruction: "Ajoutez des jambes à votre sujet, quel qu'il soit.",
      },
      "hidden-power": {
        name: "Pouvoir caché",
        instruction: "Montrez visuellement une capacité spéciale.",
      },
      "moroccan-magic": {
        name: "Magie marocaine",
        instruction: "Ajoutez une référence marocaine fantastique à votre création.",
      },
    },
    criteriaHeading: "Critères du jury",
    criteria: [
      { name: "Lisibilité", description: "Le sujet est-il reconnaissable à petite taille (aperçu 1×) ?" },
      { name: "Palette et cohérence", description: "Les couleurs sont-elles utilisées de façon cohérente ?" },
      { name: "Créativité", description: "L'idée ou le traitement visuel est-il original ?" },
      { name: "Adaptation à la contrainte", description: "La contrainte a-t-elle été intégrée de manière pertinente ?" },
    ],
    awardsHeading: "3 prix gagnants",
    awards: [
      { name: "Prix du public", description: "Élu en direct par les votes des participants dans la galerie." },
      { name: "Meilleur pixel art", description: "Choix du jury pour la maîtrise technique et la lisibilité." },
      { name: "Plus créatif", description: "Choix du jury pour l'idée la plus originale." },
    ],
    setup: {
      stepBadge: "Étape 2/2",
      title: "Choisissez votre défi",
      categoryLegend: "Catégorie",
      canvasLegend: "Taille de la toile",
      pickCategoryError: "Choisissez une catégorie pour continuer.",
      saveError: "Impossible d'enregistrer. Réessayez.",
      back: "Retour",
      saving: "Enregistrement…",
      startDrawing: "Commencer à dessiner",
    },
    competitionModal: {
      stepDemoLabel: "1. Sauvegarder la démo",
      stepCategoryLabel: "2. Choisir la catégorie",
      demoTitle: "Le défi commence ! Sauvegardez votre démo",
      demoIntro:
        "L'échauffement est terminé et la compétition démarre ! Votre dessin de démo a été sauvegardé sur cet appareil pour le retrouver plus tard. Téléchargez-le si vous le souhaitez, puis effacez la toile pour lancer le défi.",
      downloadDemoPng: "Télécharger mon dessin démo (PNG)",
      downloadedBadge: "Téléchargé !",
      savedLocallyNote: "Sauvegardé sur cet appareil — retrouvez-le à tout moment depuis le bouton « Ma démo » en haut.",
      clearAndContinue: "Effacer la toile et choisir la catégorie →",
      title: "Le défi commence ! Choisissez votre catégorie",
      intro:
        "Votre toile vierge est prête ! Choisissez votre catégorie pour la compétition — chacune débloque ses propres outils, sa palette et ses guides.",
      categoryLegend: "Choisissez votre catégorie",
      canvasLegend: "Taille de la toile",
      lockWarning:
        "Choisissez bien : votre catégorie reste verrouillée pour tout le défi (seul un administrateur peut la modifier).",
      pickCategoryError: "Choisissez une catégorie pour rejoindre la compétition.",
      saveError: "Impossible d'enregistrer votre catégorie. Réessayez.",
      later: "Plus tard",
      saving: "Enregistrement…",
      confirm: "Lancer la compétition",
    },
    demoArchive: {
      headerButton: "Ma démo",
      title: "Votre dessin de démo sauvegardé",
      subtitle: "Sauvegardé automatiquement au lancement du défi. Téléchargez-le à tout moment ou rechargez-le sur la toile.",
      savedAtPrefix: "Sauvegardé",
      downloadPng: "Télécharger PNG",
      downloadCard: "Carte Collector",
      restoreToCanvas: "Recharger sur la toile",
      restoreConfirm: "Remplacer votre toile actuelle par votre dessin de démo ? (Annulable avec Ctrl+Z.)",
      restoredToast: "Dessin de démo restauré sur la toile (Ctrl+Z pour annuler).",
      downloadedToast: "PNG de votre démo téléchargé !",
      cardDownloadedToast: "Carte Collector de votre démo téléchargée !",
    },
    close: "Compris",
  },

  ar: {
    dir: "rtl",
    langLabel: "لغة ملخص التحدي",
    headerButton: "الملخص",
    briefTitle: "ملخص التحدي",
    briefIntro: (min) =>
      `أبدع عملاً أصلياً بفن البكسل خلال ${min} دقيقة. اختر فئتك، ارسم شكلاً واضحاً، واستعدّ لتحدٍّ مفاجئ في منتصف الوقت!`,
    durationBadge: (min) => `تحدي ${min} دقيقة`,
    canvasBadge: "لوحة 32×32 أو 64×64 بكسل",
    rulesHeading: "قواعد التحدي",
    rules: [
      "عمل أصلي واحد، يركّز على عنصر رئيسي واحد.",
      "لوحة الألوان المقترحة: من 4 إلى 8 ألوان.",
      "لا تستورد رسماً أو تصميماً جاهزاً من عمل شخص آخر.",
      "سيتم الإعلان عن قيد مفاجئ (تقني أو إبداعي) في منتصف الوقت!",
    ],
    categoriesHeading: "الفئات",
    yourCategoryTag: "اختيارك",
    yourLockedCategoryHeading: "فئتك في المسابقة",
    categoriesHiddenNote:
      "تبقى الفئات مخفية أثناء الإحماء وستظهر في نافذة منبثقة بمجرد أن يبدأ المشرف التحدي!",
    categoryLockedNote: "مثبّتة طوال المسابقة — اطلب من المشرف إذا كنت بحاجة إلى تغييرها.",
    examplesLabel: "أفكار:",
    categories: {
      objects: {
        name: "أدوات ألعاب",
        description: "عناصر وأدوات سحرية أو معدات جاهزة للاستعمال داخل لعبة فيديو.",
        examples: "جرعة سحرية، سيف، مفتاح، صندوق كنز، عملة أو أداة سحرية.",
      },
      characters: {
        name: "شخصيات",
        description: "أبطال أو وحوش أو حيوانات أو شخصيات ثانوية معبّرة من عالم الألعاب.",
        examples: "بطل، وحش، حيوان أو شخصية ثانوية (NPC).",
      },
      moroccan: {
        name: "لمسة مغربية",
        description: "عناصر من التراث والثقافة المغربية أعيد تخيّلها بأسلوب فن البكسل.",
        examples: "براد شاي، طاجين، فانوس، باب تقليدي أو غرض يومي بلمسة إبداعية.",
      },
    },
    canvasHeading: "حجم اللوحة",
    canvasSizes: {
      32: { badge: "موصى به", detail: "أشكال واضحة وسريعة الإنجاز والإتقان." },
      64: { badge: "تفاصيل أكثر", detail: "مساحة أوسع للتفاصيل، لكن 4 أضعاف البكسلات." },
    },
    constraintHeading: "القيد المفاجئ",
    constraintLivePrefix: "القيد:",
    constraintKinds: {
      technical: "قاعدة في المحرر",
      creative: "توجيه إبداعي",
    },
    constraintPending:
      "في منتصف التحدي سيظهر قيد مفاجئ! لا داعي للبدء من الصفر — فقط طوّع رسمك ليناسبه. تُحفظ نسخة «قبل القيد» تلقائياً.",
    constraintModalTitle: "قيد مفاجئ!",
    constraintAdaptNote:
      "لا تبدأ من الصفر: طوّع رسمك الحالي. تم حفظ نسخة من عملك قبل القيد تلقائياً للمقارنة بين قبل وبعد.",
    constraintCreativeNote: "هذا توجيه إبداعي: جميع الأدوات تبقى متاحة.",
    constraintAccepted: "تم قبول التحدي",
    constraints: {
      "one-hue": {
        name: "لون واحد فقط",
        instruction: "لوحة الألوان محصورة في درجة لونية واحدة وتدرجاتها.",
      },
      "max-3": {
        name: "3 ألوان كحد أقصى",
        instruction: "يمكنك استخدام 3 ألوان على الأكثر في عملك. اللون الرابع محجوب.",
      },
      warm: {
        name: "ألوان دافئة",
        instruction: "تتوفر فقط لوحة الألوان الدافئة (الأحمر، البرتقالي، الأصفر، البني).",
      },
      silhouette: {
        name: "ظل فقط (Silhouette)",
        instruction: "لون واحد مصمت مع الشفافية: دع الشكل وحده يروي القصة.",
      },
      symmetry: {
        name: "تناظر (Symétrie)",
        instruction: "الرسم بالمرآة مُفعّل: كل ما ترسمه ينعكس تلقائياً في الجهة المقابلة.",
      },
      legs: {
        name: "أضف له أرجلاً",
        instruction: "أضف أرجلاً إلى موضوع رسمك مهما كان.",
      },
      "hidden-power": {
        name: "قوة خفية",
        instruction: "أظهر قدرة خاصة بشكل بصري في عملك.",
      },
      "moroccan-magic": {
        name: "سحر مغربي",
        instruction: "أضف لمسة مغربية خيالية إلى عملك الفني.",
      },
    },
    criteriaHeading: "معايير التحكيم",
    criteria: [
      { name: "الوضوح والقراءة", description: "هل يسهل التعرّف على الرسم عند تصغيره (معاينة 1×)؟" },
      { name: "تناغم الألوان", description: "هل الألوان مستعملة بشكل متناسق ومتوازن؟" },
      { name: "الإبداع", description: "هل الفكرة أو الأسلوب البصري مبتكر ومميّز؟" },
      { name: "دمج القيد المفاجئ", description: "هل تم دمج القيد المفاجئ بطريقة ذكية ومقنعة؟" },
    ],
    awardsHeading: "3 جوائز للفائزين",
    awards: [
      { name: "اختيار الجمهور", description: "يُختار بالتصويت المباشر للمشاركين في المعرض." },
      { name: "أفضل عمل فني", description: "اختيار لجنة التحكيم لأفضل إتقان ووضوح في فن البكسل." },
      { name: "الأكثر إبداعاً", description: "اختيار لجنة التحكيم لأكثر فكرة مبتكرة وجريئة." },
    ],
    setup: {
      stepBadge: "الخطوة 2/2",
      title: "اختر تحديك",
      categoryLegend: "الفئة",
      canvasLegend: "حجم اللوحة",
      pickCategoryError: "اختر فئة للمتابعة.",
      saveError: "تعذّر الحفظ. حاول مجدداً.",
      back: "رجوع",
      saving: "جارٍ الحفظ…",
      startDrawing: "ابدأ الرسم",
    },
    competitionModal: {
      stepDemoLabel: "1. حفظ رسم الديمو",
      stepCategoryLabel: "2. اختيار الفئة",
      demoTitle: "التحدي يبدأ الآن! احفظ رسمك التجريبي",
      demoIntro:
        "انتهت مرحلة الإحماء وحان وقت المسابقة! تم حفظ رسمك التجريبي تلقائياً على هذا الجهاز لتعود إليه لاحقاً في أي وقت. نزّل نسخة منه إذا أردت، ثم امسح اللوحة لبدء المسابقة.",
      downloadDemoPng: "تنزيل رسمي التجريبي (PNG)",
      downloadedBadge: "تم التنزيل!",
      savedLocallyNote: "محفوظ بأمان على هذا الجهاز — يمكنك الرجوع إليه وتنزيله في أي وقت من زر «رسم الديمو» في الأعلى.",
      clearAndContinue: "مسح اللوحة واختيار الفئة ←",
      title: "بدأت المسابقة! اختر فئتك",
      intro:
        "لوحتك نظيفة وجاهزة الآن! اختر الفئة التي تريد التنافس فيها — كل فئة تفتح أدواتها ولوحة ألوانها وأدلة الرسم الخاصة بها.",
      categoryLegend: "اختر فئتك",
      canvasLegend: "حجم اللوحة",
      lockWarning: "اختر بعناية: تبقى فئتك مثبّتة طوال المسابقة (فقط المشرف يمكنه تغييرها).",
      pickCategoryError: "اختر فئة للانضمام إلى المسابقة.",
      saveError: "تعذّر حفظ الفئة. حاول مجدداً.",
      later: "لاحقاً",
      saving: "جارٍ الحفظ…",
      confirm: "ابدأ المسابقة",
    },
    demoArchive: {
      headerButton: "رسم الديمو",
      title: "رسمك التجريبي المحفوظ",
      subtitle: "حُفظ تلقائياً عند بداية المسابقة. يمكنك تنزيله في أي وقت أو إعادته إلى اللوحة.",
      savedAtPrefix: "حُفظ في",
      downloadPng: "تنزيل PNG",
      downloadCard: "بطاقة العمل",
      restoreToCanvas: "استعادة إلى اللوحة",
      restoreConfirm: "هل تريد استبدال لوحتك الحالية برسم الديمو المحفوظ؟ (يمكن التراجع بـ Ctrl+Z.)",
      restoredToast: "تمت استعادة رسم الديمو على اللوحة (Ctrl+Z للتراجع).",
      downloadedToast: "تم تنزيل صورة رسم الديمو!",
      cardDownloadedToast: "تم تنزيل بطاقة رسم الديمو!",
    },
    close: "حسناً",
  },
};

export function briefCopy(locale: BriefLocale): BriefCopy {
  return BRIEF_COPY[locale] ?? BRIEF_COPY.en;
}

export function localizedCategory(id: CategoryId, locale: BriefLocale) {
  return briefCopy(locale).categories[id];
}

export function localizedConstraint(id: ConstraintId, locale: BriefLocale) {
  return briefCopy(locale).constraints[id];
}
