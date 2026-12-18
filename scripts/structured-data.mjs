// Build step: write the structured data (JSON-LD) straight into each page's HTML,
// so search engines see it without running JavaScript.
//   - Dentist (the clinic), built from CLINIC in js/main.js: home and booking pages
//   - WebSite: home page
//   - FAQPage: any page with [data-faq] question lists
// Breadcrumbs and the treatment pages' own markup are already written in the HTML.
// Usage: node scripts/structured-data.mjs dist
import { readFileSync, writeFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const root = process.argv[2] || "dist";

// Load the CLINIC object from js/main.js, the single place clinic details are kept.
const mainJs = readFileSync(join(root, "js/main.js"), "utf8");
const start = mainJs.indexOf("const CLINIC = {");
const end = mainJs.indexOf("\n};", start);
if (start < 0 || end < 0) throw new Error("CLINIC object not found in js/main.js");
const CLINIC = new Function(mainJs.slice(start, end + 3) + "\nreturn CLINIC;")();

const PREFIX = "[PLACEHOLDER]";
const isPlaceholder = (v) => typeof v === "string" && v.startsWith(PREFIX);
const clean = (v) => (isPlaceholder(v) ? v.slice(PREFIX.length).trim() : v);
const siteUrl = clean(CLINIC.url).replace(/\/?$/, "/");

const website = {
  "@context": "https://schema.org",
  "@type": "WebSite",
  name: CLINIC.name,
  url: siteUrl,
  inLanguage: "en-IN",
  publisher: { "@id": siteUrl + "#clinic" }
};

const dentist = {
  "@context": "https://schema.org",
  "@type": "Dentist",
  "@id": siteUrl + "#clinic",
  name: CLINIC.name,
  url: siteUrl,
  image: siteUrl + "assets/og-image.jpg",
  logo: siteUrl + "assets/brand/apple-touch-icon.png",
  medicalSpecialty: "Dentistry",
  areaServed: CLINIC.areaServed,
  hasMap: clean(CLINIC.mapLinkUrl),
  sameAs: CLINIC.profiles.filter((v) => v && !isPlaceholder(v)),
  employee: { "@type": "Person", name: clean(CLINIC.doctorName), jobTitle: `${CLINIC.doctorRole}, ${CLINIC.doctorSpecialisation}` },
  telephone: [clean(CLINIC.phone).replace(/\s/g, ""), CLINIC.landlineDial],
  email: clean(CLINIC.email),
  address: {
    "@type": "PostalAddress",
    streetAddress: clean(CLINIC.addressLine),
    addressLocality: `${CLINIC.locality}, ${CLINIC.city}`,
    addressRegion: CLINIC.region,
    postalCode: clean(CLINIC.postalCode),
    addressCountry: "IN"
  },
  openingHours: clean(CLINIC.openingHoursSchema),
  priceRange: "$$",
  currenciesAccepted: "INR",
  availableService: [
    ["General Dentistry and Teeth Cleaning", "general-dentistry"],
    ["Cosmetic Dentistry and Smile Design", "cosmetic-dentistry"],
    ["Dental Implants", "dental-implants"],
    ["Orthodontics and Clear Aligners", "braces-and-aligners"],
    ["Root Canal Treatment (RCT)", "root-canal-treatment"],
    ["Pediatric and Children's Dentistry", "childrens-dentistry"]
  ].map(([name, slug]) => ({ "@type": "MedicalProcedure", name, url: `${siteUrl}treatments/${slug}/` }))
};

const decode = (s) => s
  .replace(/&nbsp;/g, " ").replace(/&bull;/g, "•").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
  .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, "&");
const text = (html) => decode(html.replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();

// The questions in every [data-faq] list: consecutive <details class="disclosure"> blocks.
function faqsIn(html) {
  const faqs = [];
  const listRe = /data-faq[^>]*>/g;
  let list;
  while ((list = listRe.exec(html))) {
    const itemRe = /\s*<details class="disclosure">([\s\S]*?)<\/details>/y;
    itemRe.lastIndex = listRe.lastIndex;
    let item;
    while ((item = itemRe.exec(html))) {
      const q = item[1].match(/class="disclosure-title"[^>]*>([\s\S]*?)<\/h\d>/);
      const a = item[1].match(/class="disclosure-body"[^>]*>([\s\S]*)<\/div>/);
      if (q && a) faqs.push({ "@type": "Question", name: text(q[1]), acceptedAnswer: { "@type": "Answer", text: text(a[1]) } });
    }
  }
  return faqs;
}

const script = (data) => `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, "\\u003c")}</script>`;

const htmlFiles = (dir) => readdirSync(dir).flatMap((name) => {
  const p = join(dir, name);
  return statSync(p).isDirectory() ? htmlFiles(p) : name.endsWith(".html") ? [p] : [];
});

for (const file of htmlFiles(root)) {
  const html = readFileSync(file, "utf8");
  const page = (html.match(/<body[^>]*data-page="([^"]+)"/) || [])[1];
  const blocks = [];
  if (page === "home") blocks.push(website);
  if (page === "home" || page === "book") blocks.push(dentist);
  const faqs = faqsIn(html);
  if (faqs.length) blocks.push({ "@context": "https://schema.org", "@type": "FAQPage", mainEntity: faqs });
  if (!blocks.length) continue;
  if (!html.includes("</head>")) throw new Error(`No </head> in ${file}`);
  writeFileSync(file, html.replace("</head>", `  ${blocks.map(script).join("\n  ")}\n</head>`));
  console.log(`${file}: ${blocks.map((b) => b["@type"]).join(", ")}${faqs.length ? ` (${faqs.length} questions)` : ""}`);
}
