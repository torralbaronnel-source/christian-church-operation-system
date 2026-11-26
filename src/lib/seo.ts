/**
 * The public face of COSS.life, in one place.
 *
 * The product page is served at the platform root to a signed-out visitor and at
 * `/platform` for a direct link, so both routes read their title, description and
 * structured data from here rather than repeating it.
 */

export const siteUrl = "https://coss.life";

export const siteName = "COSS.life";

/** The name a search result shows. Keep it under about 60 characters. */
export const pageTitle = "COSS.life - Church Operations System for local churches";

/** The description a search result shows. Keep it under about 155 characters. */
export const pageDescription =
  "Membership, QR check-in, ministry lineups, tithes and offerings, certificates and pastoral care in one system, with every church's records kept apart.";

/**
 * The logo, as a real file on the site.
 *
 * Social platforms want a raster image here and mostly ignore an SVG, so the
 * card is the 1200x630 cover, with the emblem as the structured-data logo.
 */
export const socialImage = `${siteUrl}/brand/coss-cover.jpg`;

export const socialImageAlt = "COSS.life - Church Operations System";

/** The emblem on its own, used wherever the logo is shown without the wordmark. */
export const brandMark = `${siteUrl}/brand/coss-mark.png`;

/** What the product is, for the structured data block on the product page. */
export const structuredData = {
  "@context": "https://schema.org",
  "@type": "SoftwareApplication",
  name: siteName,
  applicationCategory: "BusinessApplication",
  applicationSubCategory: "Church management",
  operatingSystem: "Web browser",
  url: siteUrl,
  description: pageDescription,
  logo: brandMark,
  image: socialImage,
  inLanguage: "en",
  areaServed: {
    "@type": "Country",
    name: "Philippines",
  },
  audience: {
    "@type": "Audience",
    audienceType: "Local churches",
  },
  featureList: [
    "Member roll with permanent member numbers",
    "Permanent QR member check-in",
    "Ministry lineups and service scheduling",
    "Tithes, offerings, budgets and expense approvals",
    "Certificates for baptism, dedication, wedding and membership class",
    "Prayer requests with separate public, intercessory and pastoral views",
    "Role-based access with masked contact details",
  ],
  offers: {
    "@type": "Offer",
    // No price is published: every church is quoted after its request is reviewed.
    // Saying so is more accurate than printing an invented figure.
    availability: "https://schema.org/InStock",
    priceSpecification: {
      "@type": "PriceSpecification",
      priceCurrency: "PHP",
      description: "Quoted per church after a portal request is reviewed.",
    },
  },
} as const;

/** The questions the product page answers, for search engines that read FAQ data. */
export const faqStructuredData = {
  "@context": "https://schema.org",
  "@type": "FAQPage",
  mainEntity: [
    {
      "@type": "Question",
      name: "Do we need our own server or IT staff?",
      acceptedAnswer: {
        "@type": "Answer",
        text: "No. Each church gets its own address on coss.life, like yourchurch.coss.life, with its own public welcome page. Everything runs in the browser, including the attendance desk and the giving screens.",
      },
    },
    {
      "@type": "Question",
      name: "What do member numbers look like?",
      acceptedAnswer: {
        "@type": "Answer",
        text: "A permanent number in the form CCOS-2026-00001, issued once per member and never reused. It is what the QR pass carries and what a certificate prints.",
      },
    },
    {
      "@type": "Question",
      name: "Who can see phone numbers and birthdays?",
      acceptedAnswer: {
        "@type": "Answer",
        text: "Only the seats that need them. Church Admin, Senior Pastor and Associate Pastor read full contact details; department heads, ushers and members read a masked number such as 0917-***-4567, and the masking happens on the server.",
      },
    },
    {
      "@type": "Question",
      name: "Can one person serve two churches?",
      acceptedAnswer: {
        "@type": "Answer",
        text: "Yes. A person signs in once with one email and password, then chooses which church to enter. The role they hold in one church carries no authority in the other.",
      },
    },
    {
      "@type": "Question",
      name: "Is our giving kept separate from another church's?",
      acceptedAnswer: {
        "@type": "Answer",
        text: "Yes. Every record belongs to one church, and each request is answered only for the church on that address.",
      },
    },
  ],
} as const;
