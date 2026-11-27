/**
 * What the landing needs to know about us. Edit here; nothing else names these.
 *
 * `whatsapp` — international form, digits only (e.g. 2010…). Empty: every
 * "WhatsApp" button stays hidden rather than leading nowhere.
 * `leadsEndpoint` — where a demo request is posted (the platform's public
 * leads route, same origin through nginx). A failure says so and offers
 * WhatsApp; it never pretends the request went through.
 */
export const SITE = {
  whatsapp: '201114345007',
  leadsEndpoint: '/api/site/leads',
} as const;
