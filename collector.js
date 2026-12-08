// BM1 Feedback collector (formerly BM1 Issue; internal names like bm1-issue-ui stay for compatibility):
// website feedback in the style of BugHerd. One classic script, two modes:
//  - widget:    /embed.js sets window.__bm1Issue = { base, key, mode: 'widget' } and loads this file on a
//               customer website. Token in localStorage, screenshot with modern-screenshot (loaded lazily).
//  - extension: the browser extension sets window.__bm1Issue = { mode: 'extension', project, projects } in
//               its isolated world and injects this file; API calls and screenshots go through background.js.
// All UI lives in one closed shadow root. Nothing is added to the global scope except window.__bm1Issue
// (which also serves as the guard: window.__bm1Issue.app is set once the collector runs).
(() => {
  'use strict';
  const cfg = window.__bm1Issue;
  if (!cfg || typeof cfg !== 'object' || cfg.app) return;
  cfg.app = { activate() {} };

  const MODE = cfg.mode === 'extension' ? 'extension' : 'widget';
  const ext = MODE === 'extension' ? (globalThis.browser ?? globalThis.chrome) : null;
  const BASE = String(cfg.base || '').replace(/\/+$/, '');
  const BASE_ORIGIN = (() => { try { return new URL(BASE).origin; } catch { return ''; } })();
  const ACCENT = '#c93a14';      // accent for text, pins and the marker (5.1:1 on white)
  const ACCENT_DECO = '#ff5a36'; // decorative accent only (logo mark, highlight fill), never small text
  const enc = encodeURIComponent;

  // ---------------------------------------------------------------------------------------------
  // Storage (widget mode only; the extension keeps its token in extension storage)

  const TOKEN_KEY = `bm1-issue-token:${cfg.key}`;
  const NAME_KEY = `bm1-issue-name:${cfg.key}`;
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { if (v === null || v === undefined) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* storage blocked */ } },
  };

  // ---------------------------------------------------------------------------------------------
  // Texts in German, English and French (German and French address the user formally). tr(key, ...args):
  // plain strings or functions for texts with parameters. Language: the account's choice (/api/v1/me
  // `lang`, in the extension handed over as cfg.lang), else the widget's (`lang` from /api/v1/widget, from
  // Accept-Language), else the browser's, else English. Missing fields (older server) are fine.

  const NN = ' ', NB = ' '; // French: narrow no-break space before ? ! ; and inside « », no-break space before :
  const TAGS_DE = {
    a: 'Link', button: 'Schaltfläche', img: 'Bild', picture: 'Bild', svg: 'Grafik', video: 'Video', iframe: 'eingebetteter Inhalt',
    h1: 'Überschrift', h2: 'Überschrift', h3: 'Überschrift', h4: 'Überschrift', h5: 'Überschrift', h6: 'Überschrift', p: 'Absatz',
    input: 'Eingabefeld', textarea: 'Eingabefeld', select: 'Auswahlliste', label: 'Beschriftung', form: 'Formular', ul: 'Liste', ol: 'Liste',
    li: 'Listeneintrag', nav: 'Navigation', header: 'Kopfbereich', footer: 'Fußbereich', main: 'Hauptbereich', section: 'Abschnitt',
    article: 'Artikel', aside: 'Randbereich', table: 'Tabelle', tr: 'Tabellenzeile', td: 'Tabellenzelle', th: 'Tabellenkopf', figure: 'Abbildung',
    body: 'ganze Seite', span: 'Text', strong: 'Text', em: 'Text', div: 'Bereich',
  };
  const TAGS_EN = {
    a: 'Link', button: 'Button', img: 'Image', picture: 'Image', svg: 'Graphic', video: 'Video', iframe: 'Embedded content',
    h1: 'Heading', h2: 'Heading', h3: 'Heading', h4: 'Heading', h5: 'Heading', h6: 'Heading', p: 'Paragraph',
    input: 'Input field', textarea: 'Input field', select: 'Selection list', label: 'Label', form: 'Form', ul: 'List', ol: 'List',
    li: 'List item', nav: 'Navigation', header: 'Header', footer: 'Footer', main: 'Main area', section: 'Section',
    article: 'Article', aside: 'Sidebar', table: 'Table', tr: 'Table row', td: 'Table cell', th: 'Table header', figure: 'Figure',
    body: 'Whole page', span: 'Text', strong: 'Text', em: 'Text', div: 'Area',
  };
  const TAGS_FR = {
    a: 'Lien', button: 'Bouton', img: 'Image', picture: 'Image', svg: 'Graphique', video: 'Vidéo', iframe: 'Contenu intégré',
    h1: 'Titre', h2: 'Titre', h3: 'Titre', h4: 'Titre', h5: 'Titre', h6: 'Titre', p: 'Paragraphe',
    input: 'Champ de saisie', textarea: 'Champ de saisie', select: 'Liste de sélection', label: 'Libellé', form: 'Formulaire', ul: 'Liste', ol: 'Liste',
    li: 'Élément de liste', nav: 'Navigation', header: 'En-tête', footer: 'Pied de page', main: 'Zone principale', section: 'Section',
    article: 'Article', aside: 'Encadré', table: 'Tableau', tr: 'Ligne de tableau', td: 'Cellule de tableau', th: 'En-tête de tableau', figure: 'Figure',
    body: 'Page entière', span: 'Texte', strong: 'Texte', em: 'Texte', div: 'Zone',
  };

  const I18N = {
    de: {
      locale: 'de-DE', tags: TAGS_DE, element: 'Element', quote: (s) => `„${s}“`,
      extNoAnswer: 'Die Erweiterung antwortet nicht. Bitte laden Sie die Seite neu.',
      unreachable: 'Der Feedback-Server ist nicht erreichbar.',
      feedback: 'Feedback', list: (n) => `Hinweise (${n})`, closeOnPage: 'BM1 Feedback auf dieser Seite schließen', close: 'Schließen',
      newWindow: ' (neues Fenster)', cancelled: 'Auswahl abgebrochen.',
      popupOpened: 'Anmeldefenster geöffnet. Bitte erlauben Sie dort das Feedback.',
      signInNeeded: 'Anmeldung nötig',
      popupBlocked: 'Das Anmeldefenster wurde vom Browser blockiert. Bitte öffnen Sie es über diesen Link und erlauben Sie dort das Feedback:',
      openPopup: 'Anmeldefenster öffnen',
      connectedAs: (n) => (n ? `Verbunden als ${n}.` : 'Verbunden.'),
      reloginTitle: 'Bitte erneut anmelden',
      reloginExt: 'Die Verbindung der Erweiterung ist abgelaufen. In einem neuen Tab öffnet sich die Anmeldung; danach geht es hier weiter.',
      reconnectTitle: 'Bitte erneut verbinden',
      reconnectText: 'Die Verbindung zu BM1 Feedback ist abgelaufen. Bitte verbinden Sie sich noch einmal.',
      reconnect: 'Erneut verbinden',
      pickTitle: 'Stelle für Ihr Feedback wählen',
      pickHelp: (k) => ['Klicken Sie auf das Element, um das es geht. Mit der Tastatur: ', k('Tab'),
        ' springt zu Links und Schaltflächen, die Pfeiltasten wandern durch alle Elemente (', k('↑'), ' übergeordnet, ',
        k('↓'), ' untergeordnet, ', k('←'), ' ', k('→'), ' daneben), ', k('Eingabe'), ' wählt, ', k('Esc'), ' bricht ab.'],
      pickMarked: 'Markiertes Element wählen', choose: (d) => `Wählen: ${d}`, marked: (d) => `Markiert: ${d}`,
      noMore: (d) => `Kein weiteres Element in dieser Richtung. Markiert: ${d}`, noElement: 'Kein Element gefunden.',
      wholePage: 'Ganze Seite melden', cancel: 'Abbrechen', pickActive: 'Auswahlmodus aktiv.',
      prioNormal: 'Normal', prioHigh: 'Hoch', prioLow: 'Niedrig', project: 'Projekt',
      whatChange: 'Was soll geändert werden?', priority: 'Priorität', send: 'Senden', otherSpot: 'Andere Stelle wählen',
      formTitle: 'Feedback geben', spot: (d) => `Stelle: ${d}`, wholePageInfo: 'Gilt für die ganze Seite',
      describeChange: 'Bitte beschreiben Sie kurz, was geändert werden soll.',
      howTitle: 'Wie möchten Sie Feedback senden?',
      howText: 'Angemeldet sehen Sie Ihre Hinweise und die Antworten darauf. Ohne Anmeldung geben Sie nur Ihren Namen und Ihre E-Mail-Adresse an.',
      signIn: 'Anmelden', withoutSignIn: 'Ohne Anmeldung senden', yourName: 'Ihr Name', yourEmail: 'Ihre E-Mail-Adresse',
      emailNeeded: 'Bitte geben Sie eine gültige E-Mail-Adresse an.',
      shooting: 'Screenshot wird erstellt …', sending: 'Wird gesendet …',
      sendFailed: 'Das Senden hat nicht geklappt. Bitte versuchen Sie es noch einmal.',
      thanks: 'Danke, Ihr Feedback ist angekommen',
      saved: (ref, shot) => `Gespeichert als Aufgabe ${ref}${shot ? '' : ' (ohne Screenshot)'}.`,
      openTaskBoard: (ref) => `Aufgabe ${ref} im Board öffnen`, more: 'Weiteres Feedback geben',
      pinLabel: (ref, title, done) => `Aufgabe ${ref}: ${title}${done ? ' (erledigt)' : ''}`,
      loading: 'Wird geladen …', loadFailed: 'Die Aufgabe konnte nicht geladen werden.',
      sendComment: 'Kommentar senden', yourComment: 'Ihr Kommentar', column: 'Spalte', doneSuffix: ' (erledigt)',
      reportedBy: 'Gemeldet von', reportedOn: 'Gemeldet am', comments: (n) => `Kommentare (${n})`, unknown: 'Unbekannt',
      internal: 'intern', noComments: 'Noch keine Kommentare.', openBoard: 'Im Board öffnen',
      enterComment: 'Bitte geben Sie einen Kommentar ein.', commentFailed: 'Der Kommentar konnte nicht gesendet werden.',
      commentSent: 'Kommentar gesendet.',
      listTitle: 'Hinweise auf dieser Seite', showPins: 'Markierungen anzeigen', showDone: 'Erledigte anzeigen',
      doneInList: ', erledigt', noMarker: ', ohne Markierung',
      noOpen: 'Keine offenen Hinweise auf dieser Seite.', noneYet: 'Noch keine Hinweise auf dieser Seite.',
      signOut: 'Abmelden', signedOut: 'Abgemeldet.',
    },
    en: {
      locale: 'en-GB', tags: TAGS_EN, element: 'Element', quote: (s) => `“${s}”`,
      extNoAnswer: 'The extension is not responding. Please reload the page.',
      unreachable: 'The feedback server cannot be reached.',
      feedback: 'Feedback', list: (n) => `Notes (${n})`, closeOnPage: 'Close BM1 Feedback on this page', close: 'Close',
      newWindow: ' (new window)', cancelled: 'Selection cancelled.',
      popupOpened: 'Sign-in window opened. Please allow feedback there.',
      signInNeeded: 'Sign-in required',
      popupBlocked: 'Your browser blocked the sign-in window. Please open it with this link and allow feedback there:',
      openPopup: 'Open sign-in window',
      connectedAs: (n) => (n ? `Connected as ${n}.` : 'Connected.'),
      reloginTitle: 'Please sign in again',
      reloginExt: 'The extension’s connection has expired. Sign-in opens in a new tab; afterwards you can continue here.',
      reconnectTitle: 'Please reconnect',
      reconnectText: 'Your connection to BM1 Feedback has expired. Please connect again.',
      reconnect: 'Connect again',
      pickTitle: 'Choose the spot for your feedback',
      pickHelp: (k) => ['Click the element you mean. With the keyboard: ', k('Tab'),
        ' jumps to links and buttons, the arrow keys move through all elements (', k('↑'), ' parent, ',
        k('↓'), ' child, ', k('←'), ' ', k('→'), ' next to it), ', k('Enter'), ' selects, ', k('Esc'), ' cancels.'],
      pickMarked: 'Select highlighted element', choose: (d) => `Select: ${d}`, marked: (d) => `Highlighted: ${d}`,
      noMore: (d) => `No further element in this direction. Highlighted: ${d}`, noElement: 'No element found.',
      wholePage: 'Report the whole page', cancel: 'Cancel', pickActive: 'Selection mode on.',
      prioNormal: 'Normal', prioHigh: 'High', prioLow: 'Low', project: 'Project',
      whatChange: 'What should be changed?', priority: 'Priority', send: 'Send', otherSpot: 'Choose another spot',
      formTitle: 'Give feedback', spot: (d) => `Spot: ${d}`, wholePageInfo: 'Applies to the whole page',
      describeChange: 'Please describe briefly what should be changed.',
      howTitle: 'How would you like to send feedback?',
      howText: 'Signed in, you see your feedback and the answers to it. Without signing in you only give your name and email address.',
      signIn: 'Sign in', withoutSignIn: 'Send without signing in', yourName: 'Your name', yourEmail: 'Your email address',
      emailNeeded: 'Please enter a valid email address.',
      shooting: 'Taking a screenshot …', sending: 'Sending …',
      sendFailed: 'Sending did not work. Please try again.',
      thanks: 'Thank you, your feedback has arrived',
      saved: (ref, shot) => `Saved as task ${ref}${shot ? '' : ' (without screenshot)'}.`,
      openTaskBoard: (ref) => `Open task ${ref} on the board`, more: 'Give more feedback',
      pinLabel: (ref, title, done) => `Task ${ref}: ${title}${done ? ' (done)' : ''}`,
      loading: 'Loading …', loadFailed: 'The task could not be loaded.',
      sendComment: 'Send comment', yourComment: 'Your comment', column: 'Column', doneSuffix: ' (done)',
      reportedBy: 'Reported by', reportedOn: 'Reported on', comments: (n) => `Comments (${n})`, unknown: 'Unknown',
      internal: 'internal', noComments: 'No comments yet.', openBoard: 'Open on the board',
      enterComment: 'Please enter a comment.', commentFailed: 'The comment could not be sent.',
      commentSent: 'Comment sent.',
      listTitle: 'Notes on this page', showPins: 'Show markers', showDone: 'Show completed',
      doneInList: ', done', noMarker: ', no marker',
      noOpen: 'No open notes on this page.', noneYet: 'No notes on this page yet.',
      signOut: 'Sign out', signedOut: 'Signed out.',
    },
    fr: {
      locale: 'fr-FR', tags: TAGS_FR, element: 'Élément', quote: (s) => `«${NN}${s}${NN}»`,
      extNoAnswer: 'L’extension ne répond pas. Veuillez recharger la page.',
      unreachable: 'Le serveur de BM1 Feedback est injoignable.',
      feedback: 'Feedback', list: (n) => `Remarques (${n})`, closeOnPage: 'Fermer BM1 Feedback sur cette page', close: 'Fermer',
      newWindow: ' (nouvelle fenêtre)', cancelled: 'Sélection annulée.',
      popupOpened: 'Fenêtre de connexion ouverte. Veuillez y autoriser les retours.',
      signInNeeded: 'Connexion requise',
      popupBlocked: `Votre navigateur a bloqué la fenêtre de connexion. Veuillez l’ouvrir avec ce lien et y autoriser les retours${NB}:`,
      openPopup: 'Ouvrir la fenêtre de connexion',
      connectedAs: (n) => (n ? `Compte connecté${NB}: ${n}.` : 'Compte connecté.'),
      reloginTitle: 'Veuillez vous reconnecter',
      reloginExt: `La connexion de l’extension a expiré. La page de connexion s’ouvre dans un nouvel onglet${NN}; vous pourrez ensuite continuer ici.`,
      reconnectTitle: 'Veuillez vous reconnecter',
      reconnectText: 'Votre connexion à BM1 Feedback a expiré. Veuillez vous reconnecter.',
      reconnect: 'Se reconnecter',
      pickTitle: 'Choisissez l’endroit concerné',
      pickHelp: (k) => [`Cliquez sur l’élément concerné. Au clavier${NB}: `, k('Tab'),
        ' passe aux liens et aux boutons, les flèches parcourent tous les éléments (', k('↑'), ' parent, ',
        k('↓'), ' enfant, ', k('←'), ' ', k('→'), ' voisin), ', k('Entrée'), ' sélectionne, ', k('Échap'), ' annule.'],
      pickMarked: 'Choisir l’élément en surbrillance', choose: (d) => `Choisir${NB}: ${d}`, marked: (d) => `En surbrillance${NB}: ${d}`,
      noMore: (d) => `Aucun autre élément dans cette direction. En surbrillance${NB}: ${d}`, noElement: 'Aucun élément trouvé.',
      wholePage: 'Signaler toute la page', cancel: 'Annuler', pickActive: 'Mode sélection activé.',
      prioNormal: 'Normale', prioHigh: 'Haute', prioLow: 'Basse', project: 'Projet',
      whatChange: `Que faut-il modifier${NN}?`, priority: 'Priorité', send: 'Envoyer', otherSpot: 'Choisir un autre endroit',
      formTitle: 'Donner votre avis', spot: (d) => `Endroit${NB}: ${d}`, wholePageInfo: 'Concerne toute la page',
      describeChange: 'Veuillez décrire brièvement ce qui doit être modifié.',
      howTitle: `Comment souhaitez-vous envoyer votre retour${NN}?`,
      howText: 'Une fois connecté, vous voyez vos retours et les réponses. Sans connexion, vous indiquez seulement votre nom et votre adresse e-mail.',
      signIn: 'Se connecter', withoutSignIn: 'Envoyer sans connexion', yourName: 'Votre nom', yourEmail: 'Votre adresse e-mail',
      emailNeeded: 'Veuillez saisir une adresse e-mail valide.',
      shooting: 'Capture d’écran en cours…', sending: 'Envoi en cours…',
      sendFailed: 'L’envoi n’a pas abouti. Veuillez réessayer.',
      thanks: 'Merci, votre avis nous est bien parvenu',
      saved: (ref, shot) => `Enregistré comme tâche ${ref}${shot ? '' : ' (sans capture d’écran)'}.`,
      openTaskBoard: (ref) => `Ouvrir la tâche ${ref} dans le tableau`, more: 'Donner un autre avis',
      pinLabel: (ref, title, done) => `Tâche ${ref}${NB}: ${title}${done ? ' (terminée)' : ''}`,
      loading: 'Chargement…', loadFailed: 'La tâche n’a pas pu être chargée.',
      sendComment: 'Envoyer le commentaire', yourComment: 'Votre commentaire', column: 'Colonne', doneSuffix: ' (terminée)',
      reportedBy: 'Signalé par', reportedOn: 'Signalé le', comments: (n) => `Commentaires (${n})`, unknown: 'Inconnu',
      internal: 'interne', noComments: 'Aucun commentaire pour l’instant.', openBoard: 'Ouvrir dans le tableau',
      enterComment: 'Veuillez saisir un commentaire.', commentFailed: 'Le commentaire n’a pas pu être envoyé.',
      commentSent: 'Commentaire envoyé.',
      listTitle: 'Remarques sur cette page', showPins: 'Afficher les repères', showDone: 'Afficher les tâches terminées',
      doneInList: ', terminée', noMarker: ', sans repère',
      noOpen: 'Aucune remarque ouverte sur cette page.', noneYet: 'Aucune remarque sur cette page pour l’instant.',
      signOut: 'Se déconnecter', signedOut: 'Déconnexion effectuée.',
    },
  };

  /** 'de-AT' → 'de'; null for languages without texts. */
  const langOf = (l) => { const s = String(l ?? '').trim().toLowerCase().slice(0, 2); return Object.prototype.hasOwnProperty.call(I18N, s) ? s : null; };
  const browserLang = () => {
    const list = Array.isArray(navigator.languages) && navigator.languages.length ? navigator.languages : [navigator.language];
    for (const l of list) { const x = langOf(l); if (x) return x; }
    return null;
  };
  // Widget: the account's language from the last visit, so the bar does not switch on every page load.
  const LANG_KEY = `bm1-issue-lang:${cfg.key}`;
  const langFrom = { me: langOf(cfg.lang) ?? (MODE === 'widget' ? langOf(store.get(LANG_KEY)) : null), widget: null };
  let LANG = langFrom.me ?? browserLang() ?? 'en';
  const dict = () => I18N[LANG] ?? I18N.en;
  const tr = (key, ...args) => {
    const v = dict()[key] ?? I18N.en[key];
    return typeof v === 'function' ? v(...args) : (v ?? key);
  };

  // ---------------------------------------------------------------------------------------------
  // Transport: transport.api(method, path, body) → { ok, status, data }, transport.screenshot() →
  // { image, cssWidth } | null. Same interface in both modes.

  const loadImage = (src) => new Promise((resolve, reject) => {
    const i = new Image();
    i.onload = () => resolve(i);
    i.onerror = () => reject(new Error('image'));
    i.src = src;
  });
  const timeout = (p, ms) => Promise.race([p, new Promise(r => setTimeout(() => r(null), ms))]);

  /** modern-screenshot, loaded once on demand from the BM1 Feedback server. */
  let libPromise = null;
  function screenshotLib() {
    if (window.modernScreenshot) return Promise.resolve(window.modernScreenshot);
    libPromise ??= new Promise((resolve) => {
      const s = document.createElement('script');
      s.charset = 'utf-8';
      s.src = `${BASE}/widget/modern-screenshot.js`;
      s.async = true;
      // The library is UMD: an AMD loader on the page (RequireJS) would swallow it, so hide define() briefly.
      const amd = typeof window.define === 'function' && window.define.amd ? window.define : null;
      if (amd) window.define = undefined;
      const done = () => { if (amd) window.define = amd; s.remove(); resolve(window.modernScreenshot ?? null); };
      s.onload = done;
      s.onerror = done;
      (document.head || document.documentElement).append(s);
    }).then((lib) => { if (!lib) libPromise = null; return lib; });
    return libPromise;
  }

  /** Widget: render the visible part of the page (scroll position included) without our own UI. */
  async function widgetScreenshot() {
    const lib = await screenshotLib();
    if (!lib) return null;
    const de = document.documentElement;
    const width = de.clientWidth || innerWidth, height = innerHeight, sx = scrollX, sy = scrollY;
    const canvas = await lib.domToCanvas(de, {
      width, height, scale: Math.min(devicePixelRatio || 1, 2), timeout: 8000,
      filter: (node) => node !== host,
      // Scrolled boxes inside the page keep their position; the page scroll itself is applied below.
      features: { restoreScrollPosition: true },
      onCloneNode: (clone) => {
        // Shift the whole document up instead of transforming it, so position:fixed parts stay where they are.
        clone.style.setProperty('margin-top', `${-sy}px`, 'important');
        clone.style.setProperty('margin-left', `${-sx}px`, 'important');
        clone.style.setProperty('height', 'auto', 'important');
        clone.style.setProperty('overflow', 'visible', 'important');
        const body = [...clone.children].find(n => n.localName === 'body');
        if (body && (sx || sy)) body.style.transform = '';
      },
    });
    return { image: canvas, cssWidth: width };
  }

  const transport = MODE === 'extension' ? {
    connected: () => true,
    async api(method, path, body) {
      const r = await ext.runtime.sendMessage({ type: 'bm1-issue:api', method, path, body }).catch(() => null);
      return r ?? { ok: false, status: 0, data: { error: tr('extNoAnswer') } };
    },
    async screenshot() {
      const url = await ext.runtime.sendMessage({ type: 'bm1-issue:screenshot' }).catch(() => null);
      return url ? { image: await loadImage(url), cssWidth: innerWidth } : null;
    },
  } : {
    connected: () => !!store.get(TOKEN_KEY),
    async api(method, path, body) {
      const token = store.get(TOKEN_KEY);
      if (!token) return { ok: false, status: 401, data: {} };
      const headers = { Authorization: `Bearer ${token}` };
      if (body !== undefined) headers['Content-Type'] = 'application/json';
      let res;
      try {
        res = await fetch(BASE + path, { method, headers, mode: 'cors', credentials: 'omit', cache: 'no-store', body: body !== undefined ? JSON.stringify(body) : undefined });
      } catch {
        return { ok: false, status: 0, data: { error: tr('unreachable') } };
      }
      const data = await res.json().catch(() => ({}));
      if (res.status === 401) { store.set(TOKEN_KEY, null); store.set(NAME_KEY, null); }
      return { ok: res.ok, status: res.status, data };
    },
    screenshot: widgetScreenshot,
  };

  // ---------------------------------------------------------------------------------------------
  // Page helpers: selector, element description, browser data

  const cssEscape = (s) => (globalThis.CSS?.escape ? CSS.escape(s) : String(s).replace(/[^a-zA-Z0-9_-]/g, '\\$&'));
  /** Ids that look generated (framework counters, hashes) change between page loads. */
  const stableId = (id) => /^[A-Za-z][\w-]{0,63}$/.test(id) && !/\d{4,}/.test(id) && !/[0-9a-f]{8,}/i.test(id)
    && !/^(ember|react|radix|headlessui|mui|rc-|yui_|ext-gen|j_id)/i.test(id);
  const countOf = (sel) => { try { return document.querySelectorAll(sel).length; } catch { return 0; } };
  const TEST_ATTRS = ['data-testid', 'data-test', 'data-cy', 'data-qa'];

  /** Robust CSS selector: a stable id, a test attribute, else the shortest unique :nth-of-type path. */
  function selectorFor(el) {
    if (el.id && stableId(el.id) && countOf(`#${cssEscape(el.id)}`) === 1) return `#${cssEscape(el.id)}`;
    for (const a of TEST_ATTRS) {
      const v = el.getAttribute(a);
      if (v && v.length < 80) { const s = `[${a}="${cssEscape(v)}"]`; if (countOf(s) === 1) return s; }
    }
    const parts = [];
    for (let e = el; e && e.nodeType === 1 && e !== document.documentElement; e = e.parentElement) {
      if (e !== el && e.id && stableId(e.id) && countOf(`#${cssEscape(e.id)}`) === 1) { parts.unshift(`#${cssEscape(e.id)}`); break; }
      if (e === document.body) { parts.unshift('body'); break; }
      const tag = e.localName;
      const same = e.parentElement ? [...e.parentElement.children].filter(c => c.localName === tag) : [];
      parts.unshift(same.length > 1 ? `${tag}:nth-of-type(${same.indexOf(e) + 1})` : tag);
    }
    // Shortest unique tail (at least three steps, so it survives small changes elsewhere on the page).
    for (let i = Math.max(0, parts.length - 3); i >= 0; i--) {
      const s = parts.slice(i).join(' > ');
      if (countOf(s) === 1 && document.querySelector(s) === el) return s;
    }
    return parts.join(' > ');
  }

  function resolve(selector) {
    if (!selector) return null;
    try { return document.querySelector(selector); } catch { return null; }
  }

  const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
  const short = (s, n = 60) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

  /** Readable description of an element for the UI and screen readers. */
  function describe(el) {
    const d = dict();
    const kind = d.tags[el.localName] ?? d.element;
    const label = clean(el.getAttribute('aria-label') || el.getAttribute('alt') || el.getAttribute('title') || el.getAttribute('placeholder')
      || (el.localName === 'body' ? '' : (el.children.length < 40 ? el.innerText : el.textContent || '').slice(0, 200)));
    return label ? `${kind} ${d.quote(short(label))}` : `${kind} (${el.localName})`;
  }

  function browserData() {
    const ua = navigator.userAgent;
    const m = (re) => re.exec(ua)?.[1];
    let browser = '';
    if (m(/Edg(?:e|A|iOS)?\/([\d.]+)/)) browser = `Edge ${m(/Edg(?:e|A|iOS)?\/(\d+)/)}`;
    else if (m(/OPR\/(\d+)/)) browser = `Opera ${m(/OPR\/(\d+)/)}`;
    else if (m(/(?:Firefox|FxiOS)\/(\d+)/)) browser = `Firefox ${m(/(?:Firefox|FxiOS)\/(\d+)/)}`;
    else if (m(/(?:Chrome|CriOS)\/(\d+)/)) browser = `Chrome ${m(/(?:Chrome|CriOS)\/(\d+)/)}`;
    else if (m(/Version\/([\d.]+).*Safari/)) browser = `Safari ${m(/Version\/([\d.]+).*Safari/)}`;
    let os = '';
    if (/Windows NT 10/.test(ua)) os = 'Windows 10/11';
    else if (m(/Windows NT ([\d.]+)/)) os = `Windows NT ${m(/Windows NT ([\d.]+)/)}`;
    else if (m(/(?:iPhone|CPU) OS ([\d_]+)/)) os = `iOS ${m(/(?:iPhone|CPU) OS ([\d_]+)/).replace(/_/g, '.')}`;
    else if (m(/Android ([\d.]+)/)) os = `Android ${m(/Android ([\d.]+)/)}`;
    else if (/Mac OS X/.test(ua)) os = navigator.maxTouchPoints > 1 ? 'iPadOS' : 'macOS';
    else if (/CrOS/.test(ua)) os = 'ChromeOS';
    else if (/Linux/.test(ua)) os = 'Linux';
    return {
      browser, os, userAgent: ua, viewport: `${innerWidth}×${innerHeight}`, screen: `${screen.width}×${screen.height}`,
      devicePixelRatio: devicePixelRatio || 1, pageTitle: document.title,
    };
  }

  const pageUrl = () => location.href.split('#')[0];
  /** The browser's own variant if it is the UI language (en-US vs. en-GB), else the language's default. */
  const dateLocale = () => (langOf(navigator.language) === LANG ? navigator.language : dict().locale);
  const fmtDate = (v) => {
    const d = new Date(v);
    return Number.isNaN(d.getTime()) ? String(v ?? '') : d.toLocaleString(dateLocale(), { dateStyle: 'medium', timeStyle: 'short' });
  };

  // ---------------------------------------------------------------------------------------------
  // UI: closed shadow root on <html>

  // Style "Studio": warm paper and ink, rounded headings in the system font (no web fonts on customer sites).
  const INK = '#1d1a16', MUTED = '#6b6257', LINE = '#e7dfd2', FIELD = '#8a7f70', PAPER = '#fbf7f1', DANGER = '#b3261e';
  const ROUND = 'ui-rounded, "SF Pro Rounded", system-ui, -apple-system, "Segoe UI", sans-serif';
  const CSS_TEXT = `
    :host { all: initial; }
    *, *::before, *::after { box-sizing: border-box; }
    [hidden] { display: none !important; }
    .ui { font: 15px/1.5 system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; color: ${INK}; }
    .ui.capturing { visibility: hidden; }
    .vh { position: absolute !important; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); clip-path: inset(50%); white-space: nowrap; }
    button, select, textarea, input { font: inherit; }
    button { min-height: 40px; min-width: 40px; padding: .5rem 1.15rem; border-radius: 999px; border: 1px solid ${INK}; background: ${INK}; color: #fff;
      font-weight: 600; cursor: pointer; line-height: 1.2; }
    button:hover { background: #3a342c; border-color: #3a342c; }
    button.ghost { background: #fff; color: ${INK}; border-color: ${LINE}; }
    button.ghost:hover { background: ${PAPER}; border-color: #d8cfbf; }
    button[disabled] { opacity: .55; cursor: not-allowed; }
    a { color: ${ACCENT}; text-decoration: underline; text-underline-offset: 2px; }
    a:hover { color: ${INK}; }
    /* Focus: ink ring with a white gap, so it shows on light and dark pages alike. */
    button:focus-visible, a:focus-visible, select:focus-visible, textarea:focus-visible, input:focus-visible, [tabindex]:focus-visible {
      outline: 3px solid ${INK}; outline-offset: 3px; box-shadow: 0 0 0 3px #fff; }
    button:not(.ghost):not(.close):focus-visible { box-shadow: 0 0 0 3px #fff, inset 0 0 0 2px #fff; }
    h2:focus { outline: none; } h2:focus-visible { outline: 3px solid ${INK}; outline-offset: 3px; box-shadow: none; border-radius: 4px; }

    .hl { position: fixed; z-index: 2147483645; pointer-events: none; border: 2px solid ${ACCENT}; background: rgba(255,90,54,.08);
      border-radius: 4px; box-shadow: 0 0 0 1px rgba(255,255,255,.7); }
    .dot { position: fixed; z-index: 2147483646; pointer-events: none; width: 22px; height: 22px; margin: -11px 0 0 -11px; border-radius: 50%;
      background: ${ACCENT}; border: 3px solid #fff; box-shadow: 0 2px 8px -1px rgba(29,26,22,.45); }

    .bar { position: fixed; z-index: 2147483647; right: 16px; bottom: 16px; display: flex; gap: .5rem; align-items: center; }
    .bar button { box-shadow: 0 12px 30px -10px rgba(29,26,22,.35), 0 1px 3px rgba(29,26,22,.12); }
    .bar .main { display: inline-flex; align-items: center; gap: .55rem; min-height: 46px; padding: .5rem 1.25rem .5rem .6rem;
      font-family: ${ROUND}; font-size: 1rem; letter-spacing: .01em; }
    .bar .main[aria-pressed="true"] { background: ${ACCENT}; border-color: ${ACCENT}; }
    .mark { flex: none; display: inline-grid; place-items: center; width: 22px; height: 22px; border-radius: 50%; background: ${ACCENT_DECO};
      color: #fff; font-size: 13px; font-weight: 800; line-height: 1; }
    .bar .main[aria-pressed="true"] .mark { background: #fff; color: ${ACCENT}; }
    .bar .ghost { min-height: 46px; }
    .bar .proj select { width: auto; max-width: 16rem; min-height: 46px; border-radius: 999px; padding: .5rem 1rem; font-weight: 700;
      box-shadow: 0 12px 30px -10px rgba(29,26,22,.35), 0 1px 3px rgba(29,26,22,.12); }

    .pin { position: fixed; z-index: 2147483644; width: 28px; height: 28px; min-width: 28px; min-height: 28px; padding: 0; margin: -14px 0 0 -14px;
      border-radius: 50% 50% 50% 4px; border: 2px solid #fff; background: ${ACCENT}; color: #fff; font: 700 12px/24px ${ROUND};
      text-align: center; box-shadow: 0 4px 10px -3px rgba(29,26,22,.5); }
    .pin:hover { background: #a82f0f; border-color: #fff; }
    .pin.done { background: ${MUTED}; }
    .pin.flash { outline: 3px solid ${INK}; outline-offset: 3px; }
    .marking .pin { pointer-events: none; opacity: .5; }
    @media (prefers-reduced-motion: no-preference) {
      button { transition: background-color .15s ease, border-color .15s ease; }
      .pin.flash { animation: bm1-pulse 1s ease-in-out 3; }
      @keyframes bm1-pulse { 50% { transform: scale(1.35); } }
    }

    .panel { position: fixed; z-index: 2147483647; width: min(380px, calc(100vw - 24px)); max-height: min(78vh, calc(100vh - 24px)); overflow: auto;
      background: #fff; color: ${INK}; border: 1px solid ${LINE}; border-radius: 20px; padding: 1rem 1.15rem 1.15rem;
      box-shadow: 0 12px 30px -10px rgba(29,26,22,.35), 0 2px 6px rgba(29,26,22,.06); text-align: left; }
    .panel.side { right: 12px; bottom: 76px; }
    .banner { position: fixed; z-index: 2147483647; left: 50%; transform: translateX(-50%); bottom: 76px; width: min(560px, calc(100vw - 24px));
      background: #fff; color: ${INK}; border: 1px solid ${LINE}; border-radius: 20px; padding: 1rem 1.15rem;
      box-shadow: 0 12px 30px -10px rgba(29,26,22,.35), 0 2px 6px rgba(29,26,22,.06); }
    .banner.top { bottom: auto; top: 12px; }
    .head { display: flex; justify-content: space-between; align-items: center; gap: .5rem; }
    .eyebrow { margin: 0; font-size: .78rem; text-transform: uppercase; letter-spacing: .06em; color: ${MUTED}; font-weight: 700; overflow-wrap: anywhere; }
    h2 { font-family: ${ROUND}; font-size: 1.2rem; font-weight: 700; line-height: 1.3; margin: .3rem 0 .55rem; overflow-wrap: anywhere; }
    h3 { font-family: ${ROUND}; font-size: 1rem; margin: 1.1rem 0 .3rem; }
    p { margin: .35rem 0; }
    .meta { color: ${MUTED}; font-size: .9rem; }
    .close { flex: none; min-height: 36px; padding: .25rem .8rem; background: #fff; color: ${INK}; border-color: ${LINE}; font-weight: 600; }
    .close:hover { background: ${PAPER}; border-color: #d8cfbf; }
    label { display: block; font-weight: 600; margin: .75rem 0 .3rem; }
    textarea, select, input[type="text"], input[type="email"] { width: 100%; padding: .55rem .7rem; border: 1px solid ${FIELD}; border-radius: 12px; background: #fff; color: ${INK}; }
    textarea { resize: vertical; min-height: 5.5rem; }
    select { min-height: 40px; }
    [aria-invalid="true"] { border-color: ${DANGER}; box-shadow: inset 0 0 0 1px ${DANGER}; }
    .check { display: flex; gap: .55rem; align-items: center; font-weight: 400; margin: .45rem 0; }
    .check input { width: 20px; height: 20px; margin: 0; accent-color: ${ACCENT}; }
    .actions { display: flex; flex-wrap: wrap; gap: .5rem; margin-top: 1rem; }
    .err { color: ${DANGER}; font-weight: 600; margin: .35rem 0 0; }
    .ok { background: #eef6ec; color: #1b4d24; border-left: 4px solid #2e7d3a; padding: .55rem .8rem; border-radius: 12px; }
    .where { background: ${PAPER}; border: 1px solid ${LINE}; border-radius: 12px; padding: .45rem .7rem; font-size: .9rem; overflow-wrap: anywhere; }
    .desc { white-space: pre-wrap; overflow-wrap: anywhere; }
    dl { display: grid; grid-template-columns: auto 1fr; gap: .15rem .9rem; margin: .4rem 0; font-size: .92rem; }
    dt { color: ${MUTED}; } dd { margin: 0; overflow-wrap: anywhere; }
    ol.comments, ul.tasks { list-style: none; margin: .3rem 0; padding: 0; }
    ol.comments li { border-top: 1px solid ${LINE}; padding: .55rem 0; }
    ol.comments .who { font-weight: 600; } ol.comments .when { color: ${MUTED}; font-size: .85rem; }
    .tag { display: inline-block; font-size: .75rem; font-weight: 700; padding: 0 .45rem; border-radius: 999px; background: #fdeee6; color: #8a2a0c; margin-left: .3rem; }
    ul.tasks li { margin: .35rem 0; }
    ul.tasks button { width: 100%; text-align: left; font-weight: 400; background: #fff; color: ${INK}; border-color: ${LINE}; border-radius: 12px; padding: .55rem .75rem; }
    ul.tasks button:hover { background: ${PAPER}; border-color: #d8cfbf; }
    ul.tasks .num { display: inline-block; min-width: 2.2rem; font-weight: 700; color: ${ACCENT}; }
    ul.tasks .done .num { color: ${MUTED}; }
    kbd { font-family: ui-monospace, Menlo, monospace; font-size: .85em; background: ${PAPER}; border: 1px solid #d8cfbf; border-radius: 6px; padding: 0 .3rem; }
    @media (forced-colors: active) {
      .hl { border-color: Highlight; } .dot, .pin, .mark { forced-color-adjust: none; }
      .panel, .banner { border-color: CanvasText; } button { border-color: ButtonText; }
      textarea, select, input[type="text"], input[type="email"] { border-color: CanvasText; }
    }
  `;

  let host = null, root = null, ui = null, bar = null, pinsLayer = null, box = null, dot = null, live = null;
  let feedbackBtn = null, feedbackLabel = null, listBtn = null, closeBtn = null, projectBox = null, projectBar = null;
  const state = { project: null, projects: [], tasks: [], showPins: true, showDone: false, name: '', draft: null };
  let dlg = null;          // open dialog { node, opener, onClose }
  let pickCtl = null;      // marking mode controller { stop, banner }
  let pendingPick = false; // start marking once connected
  let layoutTimer = 0;
  const hiddenWidgets = [];

  /** Element builder: properties where the element has them, attributes otherwise; on* are listeners. */
  function h(tag, props = {}, ...kids) {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (v === undefined || v === null || v === false) continue;
      if (k.startsWith('on') && typeof v === 'function') n.addEventListener(k.slice(2), v);
      else if (k in n && k !== 'role' && !k.includes('-')) n[k] = v;
      else n.setAttribute(k, v === true ? '' : String(v));
    }
    n.append(...kids.flat().filter(k => k !== null && k !== undefined && k !== false));
    return n;
  }

  const announce = (text) => { if (!live) return; live.textContent = ''; setTimeout(() => { if (live) live.textContent = text; }, 50); };
  const isOwn = (n) => !!host && (n === host || host.contains(n));

  function mount() {
    if (host) return;
    host = document.createElement('bm1-issue-ui');
    host.dataset.mode = MODE;
    root = host.attachShadow({ mode: 'closed' });
    // Keyboard and focus events stay inside: page shortcuts and focus traps must not catch them.
    for (const type of ['keydown', 'keyup', 'keypress', 'focusin', 'focusout', 'input']) host.addEventListener(type, (e) => e.stopPropagation());
    ui = h('div', { className: 'ui', lang: LANG });
    box = h('div', { className: 'hl', hidden: true, 'aria-hidden': 'true' });
    dot = h('div', { className: 'dot', hidden: true, 'aria-hidden': 'true' });
    pinsLayer = h('div', { className: 'pins' });
    live = h('div', { className: 'vh', role: 'status', 'aria-live': 'polite' });
    // Logo mark: decorative, the button's name is the text next to it.
    feedbackLabel = h('span', {}, tr('feedback'));
    feedbackBtn = h('button', { type: 'button', className: 'main', 'aria-pressed': 'false', onclick: onFeedbackClick },
      h('span', { className: 'mark', 'aria-hidden': 'true' }, '✓'), feedbackLabel);
    listBtn = h('button', { type: 'button', className: 'ghost', 'aria-haspopup': 'dialog', hidden: true, onclick: () => openList() }, tr('list', 0));
    closeBtn = MODE === 'extension'
      ? h('button', { type: 'button', className: 'ghost', 'aria-label': tr('closeOnPage'), title: tr('close'), onclick: unmount }, '✕')
      : null;
    // Extension on a page that belongs to several projects: the current one, switchable right in the bar.
    projectBar = MODE === 'extension' ? h('select', { id: 'bm1-bar-project', onchange: () => switchProject(projectBar.value) }) : null;
    projectBox = projectBar ? h('label', { className: 'proj', hidden: true }, h('span', { className: 'vh' }, tr('project')), projectBar) : null;
    bar = h('div', { className: 'bar', role: 'region', 'aria-label': 'BM1 Feedback' }, projectBox, listBtn, feedbackBtn, closeBtn);
    ui.append(box, dot, pinsLayer, bar, live);
    root.append(h('style', { textContent: CSS_TEXT }), ui);
    document.documentElement.append(host);
    if (MODE === 'extension') {
      // A widget built into the same page would show a second button; the extension takes over meanwhile.
      for (const w of document.querySelectorAll('bm1-issue-ui[data-mode="widget"]')) { hiddenWidgets.push([w, w.style.display]); w.style.display = 'none'; }
    }
    addEventListener('scroll', scheduleLayout, { capture: true, passive: true });
    addEventListener('resize', scheduleLayout, { passive: true });
    addEventListener('hashchange', focusHashTask);
    layoutTimer = setInterval(scheduleLayout, 2000);
    renderBar();
  }

  function unmount() {
    if (!host) return;
    stopPick();
    closeDialog(false);
    removeEventListener('scroll', scheduleLayout, { capture: true });
    removeEventListener('resize', scheduleLayout);
    removeEventListener('hashchange', focusHashTask);
    clearInterval(layoutTimer);
    for (const [w, d] of hiddenWidgets.splice(0)) w.style.display = d;
    host.remove();
    host = root = ui = bar = pinsLayer = box = dot = live = feedbackBtn = feedbackLabel = listBtn = closeBtn = projectBox = projectBar = null;
    state.tasks = [];
    state.draft = null;
  }

  function renderBar() {
    if (!host) return;
    const connected = transport.connected();
    listBtn.hidden = !connected;
    const open = state.tasks.filter(t => !t.done).length;
    ui.lang = LANG;
    feedbackLabel.textContent = tr('feedback');
    listBtn.textContent = tr('list', open);
    if (closeBtn) { closeBtn.setAttribute('aria-label', tr('closeOnPage')); closeBtn.title = tr('close'); }
    listBtn.setAttribute('aria-expanded', String(dlg?.kind === 'list'));
    feedbackBtn.setAttribute('aria-pressed', String(!!pickCtl));
    if (projectBox) {
      const many = state.projects.length > 1;
      projectBox.hidden = !many;
      projectBox.firstChild.textContent = tr('project');
      const keys = state.projects.map(p => p.key).join('\n');
      if (many && projectBar.dataset.keys !== keys) {
        projectBar.replaceChildren(...state.projects.map(p => h('option', { value: p.key }, p.name)));
        projectBar.dataset.keys = keys;
      }
      if (many && state.project) projectBar.value = state.project.key;
    }
  }

  /** Extension: another project of this page; remembered for the website, markers and list follow. */
  function switchProject(key) {
    const next = state.projects.find(p => p.key === key);
    if (!next || next.key === state.project?.key) return Promise.resolve();
    state.project = next;
    if (MODE === 'extension') ext.runtime.sendMessage({ type: 'bm1-issue:project', origin: location.origin, key: next.key, keys: state.projects.map(p => p.key) }).catch(() => {});
    state.tasks = [];
    renderPins();
    announce(`${tr('project')}: ${next.name}`);
    return loadPins();
  }

  // ---------------------------------------------------------------------------------------------
  // Dialogs (non-modal, labelled, Esc closes, focus goes in and back)

  function panel(kind, titleId, ...kids) {
    return h('section', { className: 'panel side', role: 'dialog', 'aria-modal': 'false', 'aria-labelledby': titleId, 'data-kind': kind, lang: LANG }, ...kids);
  }
  const closeButton = (label = tr('close')) => h('button', { type: 'button', className: 'close', onclick: () => closeDialog(true) }, label);
  const header = (eyebrow) => h('div', { className: 'head' }, h('p', { className: 'eyebrow' }, eyebrow), closeButton());

  function openDialog(node, { opener = null, focus = null, onClose = null, kind = '' } = {}) {
    closeDialog(false);
    dlg = { node, opener: opener ?? (isOwn(document.activeElement) ? null : document.activeElement), onClose, kind };
    node.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); closeDialog(true); } });
    ui.append(node);
    (focus ?? node.querySelector('h2') ?? node).focus({ preventScroll: true });
    renderBar();
    scheduleLayout();
  }

  function closeDialog(restoreFocus = true) {
    if (!dlg) return;
    const { node, opener, onClose } = dlg;
    dlg = null;
    node.remove();
    onClose?.();
    renderBar();
    if (restoreFocus) {
      const target = opener && opener.isConnected && opener !== document.body ? opener : feedbackBtn;
      target?.focus({ preventScroll: true });
    }
  }

  function messageDialog(title, text, actions = []) {
    const id = 'bm1-msg-t';
    const node = panel('message', id, header('BM1 Feedback'), h('h2', { id, tabIndex: -1 }, title), h('p', {}, text),
      actions.length ? h('div', { className: 'actions' }, actions) : null);
    openDialog(node, { opener: feedbackBtn });
    return node;
  }

  // ---------------------------------------------------------------------------------------------
  // Connecting (widget) and lost sign-in

  function onFeedbackClick() {
    if (pickCtl) { stopPick(); announce(tr('cancelled')); feedbackBtn.focus(); return; }
    if (!transport.connected()) {
      // Projects with public feedback: visitors may send without an account.
      if (MODE === 'widget' && state.project?.public) {
        if (state.anon) startPick(); else chooseHowToSend();
        return;
      }
      connect();
      return;
    }
    startPick();
  }

  function chooseHowToSend() {
    messageDialog(tr('howTitle'), tr('howText'), [
      h('button', { type: 'button', onclick: () => { closeDialog(false); connect(); } }, tr('signIn')),
      h('button', { type: 'button', className: 'ghost', onclick: () => { state.anon = true; closeDialog(false); startPick(); } }, tr('withoutSignIn')),
    ]);
  }

  /** Feedback without sign-in (public projects): no token, name and address go with the task. */
  async function sendPublic(body) {
    try {
      const res = await fetch(`${BASE}/api/v1/widget/${enc(cfg.key)}/feedback`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, mode: 'cors', credentials: 'omit', cache: 'no-store',
        body: JSON.stringify({ ...body, origin: location.origin }),
      });
      return { ok: res.ok, status: res.status, data: await res.json().catch(() => ({})) };
    } catch {
      return { ok: false, status: 0, data: { error: tr('unreachable') } };
    }
  }

  function connect() {
    const url = `${BASE}/connect?w=${enc(cfg.key)}&origin=${enc(location.origin)}`;
    pendingPick = true;
    const win = window.open(url, 'bm1-issue-connect', 'popup,width=560,height=720');
    if (win) { announce(tr('popupOpened')); return; }
    messageDialog(tr('signInNeeded'), tr('popupBlocked'), [
      h('a', { href: url, target: '_blank', rel: 'opener' }, tr('openPopup'), h('span', { className: 'vh' }, tr('newWindow'))),
    ]);
  }

  function onMessage(e) {
    if (!BASE_ORIGIN || e.origin !== BASE_ORIGIN) return;
    const d = e.data;
    if (!d || d.source !== 'bm1-issue' || d.type !== 'token' || typeof d.token !== 'string' || !d.token) return;
    store.set(TOKEN_KEY, d.token);
    state.anon = false;
    store.set(NAME_KEY, typeof d.name === 'string' ? d.name : '');
    state.name = store.get(NAME_KEY) ?? '';
    if (langOf(d.lang)) setLang('me', d.lang);
    if (dlg?.kind === 'message') closeDialog(false);
    renderBar();
    announce(tr('connectedAs', state.name));
    loadPins();
    // The marking mode starts once the account's language is known, so its banner is in that language.
    const pick = pendingPick;
    pendingPick = false;
    loadMe().then(() => { if (pick) startPick(); });
  }

  /** The token is no longer valid (expired or revoked). */
  function authLost() {
    stopPick();
    state.tasks = [];
    renderPins();
    if (MODE === 'extension') {
      messageDialog(tr('reloginTitle'), tr('reloginExt'));
      return;
    }
    renderBar();
    messageDialog(tr('reconnectTitle'), tr('reconnectText'), [
      h('button', { type: 'button', onclick: () => { closeDialog(false); connect(); } }, tr('reconnect')),
    ]);
  }

  /** API call with uniform handling of a lost sign-in. */
  async function call(method, path, body, { silent = false } = {}) {
    const r = await transport.api(method, path, body);
    if (r.status === 401) {
      if (silent && MODE === 'widget') { state.tasks = []; renderPins(); renderBar(); } else authLost();
    }
    return r;
  }
  const errorText = (r, fallback) => (r?.data && typeof r.data.error === 'string' && r.data.error) || fallback;

  // ---------------------------------------------------------------------------------------------
  // Marking mode: mouse, keyboard (Tab / arrow keys / Enter) or the whole page

  function startPick() {
    if (!host || !state.project) return;
    stopPick();
    closeDialog(false);
    const opener = isOwn(document.activeElement) ? null : document.activeElement;
    const titleId = 'bm1-pick-t';
    const title = h('h2', { id: titleId, tabIndex: -1 }, tr('pickTitle'));
    const keyBtn = h('button', { type: 'button', className: 'ghost', disabled: true, onclick: () => { if (cursor) choose(cursor, null, opener); } }, tr('pickMarked'));
    const banner = h('section', { className: 'banner', role: 'dialog', 'aria-modal': 'false', 'aria-labelledby': titleId, 'aria-describedby': 'bm1-pick-help', lang: LANG },
      title,
      h('p', { id: 'bm1-pick-help' }, tr('pickHelp', (k) => h('kbd', {}, k))),
      h('div', { className: 'actions' },
        keyBtn,
        h('button', { type: 'button', className: 'ghost', onclick: () => { stopPick(); openForm(null, 0.5, 0.5, null, opener); } }, tr('wholePage')),
        h('button', { type: 'button', className: 'ghost', onclick: () => { stopPick(); announce(tr('cancelled')); restore(opener); } }, tr('cancel'))));
    ui.append(banner);
    ui.classList.add('marking');

    let cursor = null;
    const show = (el) => {
      outline(el);
      const r = el.getBoundingClientRect();
      banner.classList.toggle('top', r.bottom > innerHeight - banner.offsetHeight - 90 && r.top > banner.offsetHeight + 24);
    };
    const setCursor = (el, speak) => {
      cursor = el;
      show(el);
      keyBtn.disabled = false;
      keyBtn.textContent = tr('choose', describe(el));
      if (speak) announce(tr('marked', describe(el)));
    };
    const usable = (el) => {
      if (!(el instanceof Element) || isOwn(el)) return false;
      if (/^(script|style|link|meta|head|noscript|template|title|br|wbr)$/.test(el.localName)) return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    };
    const firstUsable = (list) => list.find(usable) ?? null;
    const move = (key) => {
      let from = cursor ?? (document.activeElement && !isOwn(document.activeElement) && document.activeElement !== document.body ? document.activeElement : null);
      let next = null;
      if (!from) next = firstUsable([...document.body.children]);
      else if (key === 'ArrowUp') next = from.parentElement && from !== document.body ? from.parentElement : null;
      else if (key === 'ArrowDown') next = firstUsable([...from.children]);
      else if (key === 'ArrowRight') { for (let s = from.nextElementSibling; s && !next; s = s.nextElementSibling) if (usable(s)) next = s; }
      else if (key === 'ArrowLeft') { for (let s = from.previousElementSibling; s && !next; s = s.previousElementSibling) if (usable(s)) next = s; }
      if (!next || next === document.documentElement) { announce(from ? tr('noMore', describe(from)) : tr('noElement')); return; }
      next.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      setCursor(next, true);
    };
    // Real element in the page's light DOM (shadow DOM of the page: its host, so the selector resolves).
    const lightTarget = (e) => {
      for (const n of e.composedPath()) if (n instanceof Element && n.getRootNode() === document) return n;
      return e.target instanceof Element ? e.target : null;
    };
    const over = (e) => { const el = lightTarget(e); if (el && !isOwn(el)) show(el); };
    const focus = (e) => { if (!isOwn(e.target) && e.target instanceof Element) setCursor(e.target, false); };
    const swallow = (e) => { if (!isOwn(e.target)) { e.preventDefault(); e.stopImmediatePropagation(); } };
    const click = (e) => {
      if (isOwn(e.target)) return;
      swallow(e);
      const el = lightTarget(e);
      if (!el || el === document.documentElement) return;
      // detail 0: a click started by the keyboard, there is no pointer position.
      choose(el, e.detail === 0 ? null : { x: e.clientX, y: e.clientY }, opener);
    };
    const key = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); stopPick(); announce(tr('cancelled')); restore(opener); return; }
      if (e.key.startsWith('Arrow') && !e.altKey && !e.ctrlKey && !e.metaKey) { e.preventDefault(); e.stopImmediatePropagation(); move(e.key); return; }
      if ((e.key === 'Enter' || e.key === ' ') && !isOwn(e.target)) {
        const el = cursor ?? (document.activeElement !== document.body ? document.activeElement : null);
        if (el && !isOwn(el)) { e.preventDefault(); e.stopImmediatePropagation(); choose(el, null, opener); }
      }
    };
    const relayout = () => { if (cursor) show(cursor); };
    addEventListener('mouseover', over, true);
    addEventListener('focusin', focus, true);
    for (const t of ['mousedown', 'mouseup', 'pointerdown', 'pointerup', 'dblclick', 'auxclick', 'submit']) addEventListener(t, swallow, true);
    addEventListener('click', click, true);
    addEventListener('keydown', key, true);
    addEventListener('scroll', relayout, { capture: true, passive: true });
    pickCtl = {
      stop() {
        removeEventListener('mouseover', over, true);
        removeEventListener('focusin', focus, true);
        for (const t of ['mousedown', 'mouseup', 'pointerdown', 'pointerup', 'dblclick', 'auxclick', 'submit']) removeEventListener(t, swallow, true);
        removeEventListener('click', click, true);
        removeEventListener('keydown', key, true);
        removeEventListener('scroll', relayout, { capture: true });
        banner.remove();
      },
    };
    renderBar();
    title.focus({ preventScroll: true });
    announce(tr('pickActive'));
  }

  function stopPick() {
    if (!pickCtl) return;
    pickCtl.stop();
    pickCtl = null;
    ui?.classList.remove('marking');
    outline(null);
    renderBar();
  }

  const restore = (el) => (el && el.isConnected && el !== document.body ? el : feedbackBtn)?.focus({ preventScroll: true });

  function outline(el) {
    if (!box) return;
    if (!el) { box.hidden = true; return; }
    const r = el.getBoundingClientRect();
    Object.assign(box.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
    box.hidden = false;
  }

  const clamp01 = (v) => Math.min(1, Math.max(0, v));

  function choose(el, point, opener) {
    stopPick();
    if (el === document.body) { openForm(null, 0.5, 0.5, null, opener); return; }
    const r = el.getBoundingClientRect();
    let px = 0.5, py = 0.5;
    if (point && r.width > 0 && r.height > 0) { px = clamp01((point.x - r.left) / r.width); py = clamp01((point.y - r.top) / r.height); }
    openForm(el, px, py, point, opener);
  }

  // ---------------------------------------------------------------------------------------------
  // Feedback form (popover at the chosen spot)

  function openForm(el, px, py, point, opener) {
    const titleId = 'bm1-form-t';
    const fieldText = h('textarea', { id: 'bm1-text', rows: 4, required: true, 'aria-required': 'true', maxLength: 20000 });
    const prio = h('select', { id: 'bm1-prio' },
      h('option', { value: 'normal', selected: true }, tr('prioNormal')), h('option', { value: 'high' }, tr('prioHigh')), h('option', { value: 'low' }, tr('prioLow')));
    const projectSel = state.projects.length > 1
      ? h('select', { id: 'bm1-project' }, state.projects.map(p => h('option', { value: p.key, selected: p.key === state.project.key }, p.name)))
      : null;
    const err = h('p', { className: 'err', id: 'bm1-text-err', hidden: true });
    const anon = MODE === 'widget' && !!state.anon && !transport.connected();
    const fieldName = anon ? h('input', { id: 'bm1-name', type: 'text', autocomplete: 'name', maxLength: 100 }) : null;
    const fieldEmail = anon ? h('input', { id: 'bm1-email', type: 'email', autocomplete: 'email', required: true, 'aria-required': 'true', maxLength: 200 }) : null;
    const emailErr = anon ? h('p', { className: 'err', id: 'bm1-email-err', hidden: true }) : null;
    // Honeypot for bots: invisible, not focusable, ignored by assistive technology.
    const trap = anon ? h('input', { type: 'text', name: 'website', tabIndex: -1, autocomplete: 'off', className: 'vh', 'aria-hidden': 'true' }) : null;
    const sendBtn = h('button', { type: 'submit' }, tr('send'));
    const cancelBtn = h('button', { type: 'button', className: 'ghost', onclick: () => closeDialog(true) }, tr('cancel'));
    const otherBtn = h('button', { type: 'button', className: 'ghost', onclick: () => { closeDialog(false); startPick(); } }, tr('otherSpot'));
    const status = h('p', { className: 'meta', role: 'status' });
    const form = h('form', { noValidate: true },
      projectSel ? [h('label', { htmlFor: 'bm1-project' }, tr('project')), projectSel] : null,
      h('label', { htmlFor: 'bm1-text' }, tr('whatChange')),
      fieldText, err,
      h('label', { htmlFor: 'bm1-prio' }, tr('priority')), prio,
      anon ? [h('label', { htmlFor: 'bm1-name' }, tr('yourName')), fieldName, h('label', { htmlFor: 'bm1-email' }, tr('yourEmail')), fieldEmail, emailErr, trap] : null,
      h('div', { className: 'actions' }, sendBtn, cancelBtn, otherBtn),
      status);
    const node = h('section', { className: 'panel', role: 'dialog', 'aria-modal': 'false', 'aria-labelledby': titleId, 'data-kind': 'form', lang: LANG },
      header(state.project.name),
      h('h2', { id: titleId, tabIndex: -1 }, tr('formTitle')),
      h('p', { className: 'where' }, el ? tr('spot', describe(el)) : tr('wholePageInfo')),
      form);
    if (!el) node.classList.add('side');
    state.draft = { el, px, py, node };
    openDialog(node, { opener, focus: fieldText, kind: 'form', onClose: () => { state.draft = null; outline(null); dot.hidden = true; } });

    const setError = (msg) => {
      err.textContent = msg;
      err.hidden = !msg;
      if (msg) { fieldText.setAttribute('aria-invalid', 'true'); fieldText.setAttribute('aria-describedby', 'bm1-text-err'); fieldText.focus(); }
      else { fieldText.removeAttribute('aria-invalid'); fieldText.removeAttribute('aria-describedby'); }
    };
    fieldText.addEventListener('input', () => { if (!err.hidden && fieldText.value.trim()) setError(''); });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const text = fieldText.value.trim();
      if (!text) { setError(tr('describeChange')); return; }
      setError('');
      if (anon) {
        const ok = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(fieldEmail.value.trim());
        emailErr.textContent = ok ? '' : tr('emailNeeded');
        emailErr.hidden = ok;
        if (ok) { fieldEmail.removeAttribute('aria-invalid'); fieldEmail.removeAttribute('aria-describedby'); }
        else { fieldEmail.setAttribute('aria-invalid', 'true'); fieldEmail.setAttribute('aria-describedby', 'bm1-email-err'); fieldEmail.focus(); return; }
      }
      const project = state.projects.find(p => p.key === projectSel?.value) ?? state.project;
      for (const b of [sendBtn, cancelBtn, otherBtn]) b.disabled = true;
      status.textContent = tr('shooting');
      const shot = await capture(state.draft);
      const screenshot = shot?.data;
      status.textContent = tr('sending');
      const payload = {
        text, priority: prio.value, url: pageUrl(), source: MODE,
        selector: el && el.isConnected ? selectorFor(el) : '',
        html: el ? el.outerHTML.slice(0, 300) : '',
        pinX: el ? px : null, pinY: el ? py : null,
        meta: { ...browserData(), ...(shot?.pin ? { shotPin: shot.pin } : {}) },
      };
      if (screenshot) payload.screenshot = screenshot;
      const r = anon
        ? await sendPublic({ ...payload, name: fieldName.value.trim(), email: fieldEmail.value.trim(), website: trap.value })
        : await call('POST', `/api/v1/projects/${enc(project.key)}/tasks`, payload);
      if (!anon && r.status === 401) return;
      if (!r.ok || !r.data?.task) {
        for (const b of [sendBtn, cancelBtn, otherBtn]) b.disabled = false;
        status.textContent = '';
        setError(errorText(r, tr('sendFailed')));
        return;
      }
      if (project.key === state.project.key && !r.data.task.hidden) { state.tasks.push(r.data.task); renderPins(); }
      done(r.data.task, !!screenshot, opener);
    });
    scheduleLayout();
  }

  /** Screenshot of the visible area with the chosen spot drawn in, and where that spot is in the image
   * (board and side panel zoom in on it); null if not possible. */
  async function capture(draft) {
    let shot = null, rect = null;
    try {
      if (MODE === 'extension') ui.classList.add('capturing');
      // Two frames so the hidden UI is really gone; the timer covers tabs where frames are paused.
      await new Promise(r => { const t = setTimeout(r, 150); requestAnimationFrame(() => requestAnimationFrame(() => { clearTimeout(t); r(); })); });
      rect = draft?.el?.isConnected ? draft.el.getBoundingClientRect() : null;
      shot = await timeout(transport.screenshot(), 20000);
    } catch { shot = null; }
    finally { ui?.classList.remove('capturing'); }
    if (!shot?.image) return null;
    try {
      let pin = null;
      const iw = shot.image.naturalWidth || shot.image.width, ih = shot.image.naturalHeight || shot.image.height;
      if (!iw || !ih) return null;
      const f = Math.min(1, 1920 / iw);
      const c = document.createElement('canvas');
      c.width = Math.round(iw * f);
      c.height = Math.round(ih * f);
      const g = c.getContext('2d');
      g.fillStyle = '#ffffff';
      g.fillRect(0, 0, c.width, c.height);
      g.drawImage(shot.image, 0, 0, c.width, c.height);
      if (rect) {
        const s = (iw / shot.cssWidth) * f;
        g.lineWidth = Math.max(2, 3 * s);
        g.strokeStyle = ACCENT;
        g.strokeRect(rect.left * s, rect.top * s, rect.width * s, rect.height * s);
        const x = (rect.left + draft.px * rect.width) * s, y = (rect.top + draft.py * rect.height) * s, rad = 10 * s;
        if (x >= 0 && y >= 0 && x <= c.width && y <= c.height) pin = { x: Math.round(x), y: Math.round(y), w: c.width, h: c.height };
        g.beginPath();
        g.arc(x, y, rad, 0, Math.PI * 2);
        g.fillStyle = ACCENT;
        g.fill();
        g.lineWidth = 3 * s;
        g.strokeStyle = '#ffffff';
        g.stroke();
      }
      return { data: c.toDataURL('image/jpeg', 0.7), pin };
    } catch {
      return null; // e.g. a tainted canvas
    }
  }

  function done(task, withShot, opener) {
    const id = 'bm1-done-t';
    const node = panel('done', id, header(state.project.name),
      h('h2', { id, tabIndex: -1 }, tr('thanks')),
      h('p', { className: 'ok' }, tr('saved', task.ref, withShot)),
      task.link ? h('p', {}, h('a', { href: task.link, target: '_blank', rel: 'noopener' }, tr('openTaskBoard', task.ref), h('span', { className: 'vh' }, tr('newWindow')))) : null,
      h('div', { className: 'actions' },
        h('button', { type: 'button', onclick: () => { closeDialog(false); startPick(); } }, tr('more')),
        h('button', { type: 'button', className: 'ghost', onclick: () => closeDialog(true) }, tr('close'))));
    openDialog(node, { opener, kind: 'done' });
  }

  // ---------------------------------------------------------------------------------------------
  // Pins of existing tasks

  async function loadPins() {
    if (!host || !state.project || !transport.connected()) return;
    const key = state.project.key;
    // Silent: an expired token on page load must not pop up a dialog; the next "Feedback" click reconnects.
    const r = await call('GET', `/api/v1/projects/${enc(key)}/pins?url=${enc(pageUrl())}`, undefined, { silent: MODE === 'widget' });
    if (!r.ok || state.project?.key !== key) return;
    state.tasks = Array.isArray(r.data?.tasks) ? r.data.tasks : [];
    renderPins();
    focusHashTask();
  }

  const visibleTasks = () => state.tasks.filter(t => state.showDone || !t.done);

  function renderPins() {
    if (!pinsLayer) return;
    pinsLayer.replaceChildren();
    if (state.showPins) {
      for (const t of visibleTasks()) {
        if (!t.selector) continue;
        t._pin = h('button', {
          type: 'button', className: `pin${t.done ? ' done' : ''}`, hidden: true,
          'aria-label': tr('pinLabel', t.ref, t.title, t.done), title: `${t.ref}: ${t.title}`,
          onclick: (e) => openTask(t, e.currentTarget),
        }, String(t.number));
        pinsLayer.append(t._pin);
      }
    }
    renderBar();
    layout();
  }

  function elementOf(t) {
    if (t._el?.isConnected) return t._el;
    t._el = resolve(t.selector);
    return t._el;
  }

  /** Point of a task on screen (viewport coordinates) or null if its element is not visible. */
  function pointOf(el, px, py) {
    const r = el.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) return null;
    return { x: r.left + (px ?? 0) * r.width, y: r.top + (py ?? 0) * r.height, r };
  }

  let rafId = 0;
  function scheduleLayout() { if (!rafId) rafId = requestAnimationFrame(() => { rafId = 0; layout(); }); }

  function layout() {
    if (!host) return;
    for (const t of state.tasks) {
      if (!t._pin || !t._pin.isConnected) continue;
      const el = elementOf(t);
      const p = el ? pointOf(el, t.pin?.x ?? 0, t.pin?.y ?? 0) : null;
      // Off-screen markers are hidden; the list ("Hinweise") reaches every task.
      const visible = p && p.y >= -10 && p.y <= innerHeight + 10 && p.x >= -10 && p.x <= innerWidth + 10;
      t._pin.hidden = !visible;
      if (visible) { t._pin.style.left = `${Math.round(p.x)}px`; t._pin.style.top = `${Math.round(p.y)}px`; }
    }
    const d = state.draft;
    if (d?.node) {
      const p = d.el?.isConnected ? pointOf(d.el, d.px, d.py) : null;
      if (p) {
        outline(d.el);
        dot.hidden = false;
        dot.style.left = `${p.x}px`;
        dot.style.top = `${p.y}px`;
        placeNear(d.node, p.x, p.y);
      } else {
        dot.hidden = true;
      }
    }
  }

  /** Popover below the point if there is room, else above; always inside the viewport. */
  function placeNear(node, x, y) {
    const w = node.offsetWidth || 380, hgt = node.offsetHeight || 300, m = 12;
    let top = y + 22;
    if (top + hgt > innerHeight - m) top = y - 22 - hgt;
    top = Math.max(m, Math.min(top, innerHeight - hgt - m));
    const left = Math.max(m, Math.min(x - w / 2, innerWidth - w - m));
    node.style.top = `${Math.round(top)}px`;
    node.style.left = `${Math.round(left)}px`;
  }

  /** #bm1-issue=<taskId>: highlight that task's marker, scroll there and show the task. */
  function focusHashTask() {
    const m = /(?:^#|&)bm1-issue=([^&]+)/.exec(location.hash);
    if (!m || !state.tasks.length) return;
    const id = decodeURIComponent(m[1]);
    const t = state.tasks.find(x => String(x.id) === id);
    if (!t) return;
    if (t.done && !state.showDone) { state.showDone = true; renderPins(); }
    if (!state.showPins) { state.showPins = true; renderPins(); }
    const el = elementOf(t);
    el?.scrollIntoView({ block: 'center', inline: 'nearest' });
    setTimeout(() => {
      layout();
      t._pin?.classList.add('flash');
      setTimeout(() => t._pin?.classList.remove('flash'), 3200);
      openTask(t, t._pin ?? feedbackBtn);
    }, 350);
  }

  // ---------------------------------------------------------------------------------------------
  // Task details with comments

  async function openTask(t, opener) {
    const id = 'bm1-task-t';
    const heading = h('h2', { id, tabIndex: -1 }, `${t.ref}: ${t.title}`);
    const body = h('div', {}, h('p', { className: 'meta' }, tr('loading')));
    const node = panel('task', id, header(state.project.name), heading, body);
    openDialog(node, { opener, focus: heading, kind: 'task' });
    const r = await call('GET', `/api/v1/projects/${enc(state.project.key)}/tasks/${enc(t.number)}`);
    if (dlg?.node !== node) return;
    if (!r.ok) { body.replaceChildren(h('p', { className: 'err' }, errorText(r, tr('loadFailed')))); return; }
    const task = r.data.task ?? t;
    const comments = Array.isArray(r.data.comments) ? r.data.comments : [];
    const field = h('textarea', { id: 'bm1-comment', rows: 3, maxLength: 20000 });
    const err = h('p', { className: 'err', id: 'bm1-comment-err', hidden: true });
    const status = h('p', { className: 'meta', role: 'status' });
    const sendBtn = h('button', { type: 'submit' }, tr('sendComment'));
    const form = h('form', { noValidate: true },
      h('label', { htmlFor: 'bm1-comment' }, tr('yourComment')), field, err,
      h('div', { className: 'actions' }, sendBtn), status);
    // replaceChildren would turn a null into the text "null": filter the optional parts.
    body.replaceChildren(...[
      h('dl', {},
        h('dt', {}, tr('column')), h('dd', {}, `${task.column || '–'}${task.done ? tr('doneSuffix') : ''}`),
        task.reporter ? [h('dt', {}, tr('reportedBy')), h('dd', {}, task.reporter)] : null,
        task.created_at ? [h('dt', {}, tr('reportedOn')), h('dd', {}, fmtDate(task.created_at))] : null),
      task.description ? h('p', { className: 'desc' }, task.description) : null,
      h('h3', {}, tr('comments', comments.length)),
      comments.length
        ? h('ol', { className: 'comments' }, comments.map(c => h('li', {},
          h('span', { className: 'who' }, c.author || tr('unknown')), c.internal ? h('span', { className: 'tag' }, tr('internal')) : null, ' ',
          h('span', { className: 'when' }, fmtDate(c.at)),
          h('p', { className: 'desc' }, c.body ?? ''))))
        : h('p', { className: 'meta' }, tr('noComments')),
      form,
      h('p', {}, h('a', { href: task.link || t.link, target: '_blank', rel: 'noopener' }, tr('openBoard'), h('span', { className: 'vh' }, tr('newWindow')))),
    ].filter(Boolean));
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const text = field.value.trim();
      if (!text) {
        err.textContent = tr('enterComment');
        err.hidden = false;
        field.setAttribute('aria-invalid', 'true');
        field.setAttribute('aria-describedby', 'bm1-comment-err');
        field.focus();
        return;
      }
      err.hidden = true;
      field.removeAttribute('aria-invalid');
      field.removeAttribute('aria-describedby');
      sendBtn.disabled = true;
      status.textContent = tr('sending');
      const res = await call('POST', `/api/v1/projects/${enc(state.project.key)}/tasks/${enc(t.number)}/comments`, { body: text });
      sendBtn.disabled = false;
      if (res.status === 401) return;
      if (!res.ok) { status.textContent = ''; err.textContent = errorText(res, tr('commentFailed')); err.hidden = false; field.focus(); return; }
      const keepOpener = dlg?.opener;
      await openTask(t, keepOpener ?? opener);
      announce(tr('commentSent'));
    });
  }

  // ---------------------------------------------------------------------------------------------
  // List of the page's tasks (keyboard alternative to the markers, settings)

  function openList() {
    if (dlg?.kind === 'list') { closeDialog(true); return; }
    const id = 'bm1-list-t';
    const pinsBox = h('input', { type: 'checkbox', id: 'bm1-show-pins', checked: state.showPins });
    const doneBox = h('input', { type: 'checkbox', id: 'bm1-show-done', checked: state.showDone });
    pinsBox.addEventListener('change', () => { state.showPins = pinsBox.checked; renderPins(); fill(); });
    doneBox.addEventListener('change', () => { state.showDone = doneBox.checked; renderPins(); fill(); });
    const list = h('ul', { className: 'tasks' });
    const fill = () => {
      const tasks = visibleTasks();
      list.replaceChildren(...(tasks.length ? tasks.map(t => h('li', { className: t.done ? 'done' : '' },
        h('button', { type: 'button', onclick: (e) => { const el = elementOf(t); el?.scrollIntoView({ block: 'center', inline: 'nearest' }); openTask(t, listBtn); } },
          h('span', { className: 'num' }, `#${t.number}`), ' ', t.title,
          h('span', { className: 'meta' }, ` – ${t.column || ''}${t.done ? tr('doneInList') : ''}${!t.selector || !elementOf(t) ? tr('noMarker') : ''}`))))
        : [h('li', { className: 'meta' }, state.tasks.length ? tr('noOpen') : tr('noneYet'))]));
    };
    fill();
    const projectSel = state.projects.length > 1
      ? h('select', { id: 'bm1-list-project' }, state.projects.map(p => h('option', { value: p.key, selected: p.key === state.project.key }, p.name)))
      : null;
    projectSel?.addEventListener('change', () => { switchProject(projectSel.value).then(fill); });
    const account = MODE === 'widget'
      ? h('p', { className: 'meta' }, `${tr('connectedAs', state.name)} `,
        h('button', { type: 'button', className: 'ghost', onclick: logout }, tr('signOut')))
      : null;
    const node = panel('list', id, header(projectSel ? 'BM1 Feedback' : state.project.name),
      h('h2', { id, tabIndex: -1 }, tr('listTitle')),
      projectSel ? [h('label', { htmlFor: 'bm1-list-project' }, tr('project')), projectSel] : null,
      h('label', { className: 'check' }, pinsBox, tr('showPins')),
      h('label', { className: 'check' }, doneBox, tr('showDone')),
      list, account);
    openDialog(node, { opener: listBtn, kind: 'list' });
  }

  function logout() {
    store.set(TOKEN_KEY, null);
    store.set(NAME_KEY, null);
    store.set(LANG_KEY, null);
    state.name = '';
    state.tasks = [];
    closeDialog(false);
    renderPins();
    renderBar();
    feedbackBtn.focus();
    announce(tr('signedOut'));
  }

  // ---------------------------------------------------------------------------------------------
  // Start

  const domReady = () => (document.readyState === 'loading'
    ? new Promise(r => document.addEventListener('DOMContentLoaded', r, { once: true })) : Promise.resolve());

  /** New language hint ('me' = account, 'widget' = server's guess). The bar and markers switch at once;
   *  an open dialog keeps its language (it carries its own lang attribute). */
  function setLang(source, value) {
    const l = langOf(value);
    if (!l) return;
    langFrom[source] = l;
    if (source === 'me' && MODE === 'widget') store.set(LANG_KEY, l);
    const next = langFrom.me ?? langFrom.widget ?? browserLang() ?? 'en';
    if (next === LANG) return;
    LANG = next;
    if (host) renderPins(); // also renders the bar
  }

  /** Widget: the signed-in account's language (older servers send none; then nothing changes). */
  async function loadMe() {
    if (!host || !transport.connected()) return;
    const r = await call('GET', '/api/v1/me', undefined, { silent: true });
    if (r.ok) setLang('me', r.data?.lang);
  }

  async function initWidget() {
    if (!cfg.key || !BASE) return;
    await domReady();
    let res;
    try {
      res = await fetch(`${BASE}/api/v1/widget/${enc(cfg.key)}?origin=${enc(location.origin)}`, { mode: 'cors', credentials: 'omit', cache: 'no-store' });
    } catch { return; }
    if (!res.ok) return; // 404: website not enabled for the project, show nothing
    const d = await res.json().catch(() => null);
    if (!d?.project?.key) return;
    state.project = d.project;
    state.projects = [d.project];
    state.name = store.get(NAME_KEY) ?? '';
    setLang('widget', d.lang);
    addEventListener('message', onMessage);
    mount();
    loadPins();
    loadMe();
  }

  /** Extension: (re)start with the projects of this website; view only (hash link) or marking mode. */
  async function activate(next) {
    const c = next && typeof next === 'object' ? next : cfg;
    const projects = Array.isArray(c.projects) && c.projects.length ? c.projects : (c.project ? [c.project] : []);
    if (!projects.length) return;
    state.projects = projects;
    const keep = state.project && projects.find(p => p.key === state.project.key);
    state.project = keep ?? projects.find(p => p.key === c.project?.key) ?? projects[0];
    setLang('me', c.lang);
    await domReady();
    const fresh = !host;
    mount();
    renderBar();
    if (fresh || !keep) await loadPins();
    if (!c.view) startPick();
  }

  cfg.app = { activate };
  if (MODE === 'extension') activate(cfg);
  else initWidget();
})();
