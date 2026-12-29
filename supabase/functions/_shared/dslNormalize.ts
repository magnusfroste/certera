// Models do not always answer in the exact shape of the design description
// (DSL). A smaller model may write header.orgName for header.institutionName,
// or put the certificate title in the header. The renderer would then print
// its placeholders ("Institution", "Certificate") on an otherwise fine design.
//
// normalizeDsl moves such answers into the expected shape. It only fills a
// field that is empty and never overwrites what the model put in the right
// place. Pure TypeScript: shared by the edge function and the tests.
import type { DiplomaDSL } from './diplomaRenderer.ts';

type Obj = Record<string, unknown>;

const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);
const text = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
const firstText = (o: Obj, keys: string[]): string | undefined => {
  for (const k of keys) {
    const t = text(o[k]);
    if (t) return t;
  }
  return undefined;
};

/** Sets target[key] from the first alias that has text, unless it is already set. */
function fill(target: Obj, key: string, source: Obj, aliases: string[]): void {
  if (text(target[key])) return;
  const v = firstText(source, aliases);
  if (v) target[key] = v;
}

const INSTITUTION = ['orgName', 'organizationName', 'organisationName', 'organization', 'organisation', 'institution', 'institutionTitle', 'org', 'school', 'issuer', 'name'];
const COURSE = ['courseName', 'course', 'programName', 'program', 'programme', 'courseTitle'];

export function normalizeDsl(raw: unknown): DiplomaDSL {
  if (!isObj(raw)) return {} as DiplomaDSL;
  const dsl: Obj = { ...raw };

  const section = (key: string): Obj => {
    const v = isObj(dsl[key]) ? { ...(dsl[key] as Obj) } : {};
    dsl[key] = v;
    return v;
  };

  // typography: "serif-classic" → { pair: "serif-classic" }
  if (text(dsl.typography)) dsl.typography = { pair: text(dsl.typography) };
  else if (isObj(dsl.typography)) fill(section('typography'), 'pair', dsl.typography as Obj, ['id', 'name', 'style']);

  // layout fields written at the top level
  const layout = section('layout');
  for (const key of ['composition', 'orientation', 'padding']) fill(layout, key, dsl, [key]);

  if (text(dsl.decorations)) dsl.decorations = [text(dsl.decorations)];

  const header = section('header');
  const body = section('body');
  const brand = isObj(dsl.brand) ? (dsl.brand as Obj) : {};

  // Some models wrap the recipient in an object of its own.
  if (isObj(dsl.recipient)) {
    fill(body, 'recipientName', dsl.recipient as Obj, ['name', 'recipientName']);
    fill(body, 'preText', dsl.recipient as Obj, ['label', 'preText', 'intro']);
  }

  // The certificate's title belongs to the body; some models put it in the
  // header or at the top level.
  fill(body, 'title', body, ['heading', 'certificateTitle', 'documentTitle']);
  fill(body, 'title', header, ['title', 'certificateTitle', 'documentTitle', 'heading']);
  fill(body, 'title', dsl, ['title', 'certificateTitle', 'documentTitle']);

  fill(header, 'institutionName', header, INSTITUTION);
  fill(header, 'institutionName', brand, ['name', 'orgName', 'organization', 'organisation']);
  fill(header, 'institutionName', dsl, ['institutionName', 'orgName', 'organization', 'organisation', 'institution']);
  // Last resort: the organisation the signer signs for.
  if (isObj(dsl.signature)) fill(header, 'institutionName', dsl.signature as Obj, ['organization', 'organisation', 'org', 'institution']);
  fill(header, 'subtitle', header, ['tagline', 'subTitle', 'sub_title', 'motto']);
  // A subtitle that only repeats the institution says nothing.
  if (text(header.subtitle) && text(header.subtitle) === text(header.institutionName)) delete header.subtitle;

  fill(body, 'recipientName', body, ['recipient', 'recipient_name', 'name']);
  fill(body, 'description', body, ['text', 'content', 'descriptionText', 'statement']);
  fill(body, 'preText', body, ['pretext', 'pre_text', 'intro']);
  fill(body, 'courseOrProgram', body, COURSE);
  fill(body, 'date', body, ['issuedDate', 'issueDate', 'dateText']);

  if (isObj(dsl.signature)) {
    const signature = section('signature');
    fill(signature, 'name', signature, ['signer', 'signerName', 'signedBy']);
    fill(signature, 'title', signature, ['role', 'position', 'jobTitle']);
  }

  // A seal given only as text still means "put a seal on it".
  if (text(dsl.seal)) dsl.seal = { text: text(dsl.seal) };
  if (isObj(dsl.seal)) {
    const seal = section('seal');
    fill(seal, 'text', seal, ['label', 'caption']);
    if (text(seal.text) && !text(seal.style)) seal.style = 'classical-round';
    if (text(seal.style) && seal.style !== 'none' && !text(seal.position)) seal.position = 'bottom-right';
  }

  return dsl as DiplomaDSL;
}

/**
 * What a design must say to be a certificate at all. Without these the
 * renderer prints placeholder words, so the answer is not usable as it is.
 */
export function missingEssentials(dsl: DiplomaDSL): string[] {
  const missing: string[] = [];
  if (!text(dsl.header?.institutionName)) missing.push('header.institutionName');
  if (!text(dsl.body?.title)) missing.push('body.title');
  return missing;
}
