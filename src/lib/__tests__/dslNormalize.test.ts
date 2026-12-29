import { describe, expect, it } from 'vitest';
import { missingEssentials, normalizeDsl } from '../../../supabase/functions/_shared/dslNormalize';
import { renderDSL } from '../../../supabase/functions/_shared/diplomaRenderer';

// What the live model answered on 2026-12-29: right content, wrong field names.
const observed = {
  palette: 'ivory-navy',
  typography: 'serif-classic',
  composition: 'classic-stack',
  decorations: ['corner-ornaments'],
  brand: { primaryColor: '#1B3A5C', accentColor: '#C9A227' },
  header: { orgName: 'Nordlys Academy', title: 'Certificate of Completion' },
  body: {
    recipientName: '{{recipient_name}}',
    description: 'This is to certify that {{recipient_name}} has successfully completed the Project Management Course.',
    courseName: 'Project Management Course',
  },
  signature: { name: 'Mr Diploma', role: 'Program Director', org: 'Nordlys Academy' },
  seal: { text: 'Nordlys Academy' },
  layout: { orientation: 'landscape' },
};

describe('normalizing a model answer in the wrong shape', () => {
  it('moves the observed answer into the expected fields', () => {
    const dsl = normalizeDsl(observed);
    expect(dsl.header?.institutionName).toBe('Nordlys Academy');
    expect(dsl.body?.title).toBe('Certificate of Completion');
    expect(dsl.body?.courseOrProgram).toBe('Project Management Course');
    expect(dsl.typography).toEqual({ pair: 'serif-classic' });
    expect(dsl.layout).toMatchObject({ orientation: 'landscape', composition: 'classic-stack' });
    expect(dsl.signature?.title).toBe('Program Director');
    expect(dsl.seal).toMatchObject({ text: 'Nordlys Academy', style: 'classical-round', position: 'bottom-right' });
    expect(missingEssentials(dsl)).toEqual([]);
  });

  it('makes the rendered diploma show the real name and title, not placeholders', () => {
    const before = renderDSL(observed as never).html;
    expect(before).toContain('>Institution<');
    expect(before).toContain('>Certificate<');
    const after = renderDSL(normalizeDsl(observed)).html;
    expect(after).toContain('Nordlys Academy');
    expect(after).toContain('Certificate of Completion');
    expect(after).toContain('Project Management Course');
    expect(after).toContain('Program Director');
    expect(after).not.toContain('>Institution<');
  });

  it('leaves a correct answer exactly as it is', () => {
    const good = {
      palette: 'ivory-navy', typography: { pair: 'sans-modern' },
      layout: { orientation: 'portrait', padding: 'normal', composition: 'banner-top' },
      header: { institutionName: 'Right School', subtitle: 'Est. 1900', title: 'ignored' },
      body: { title: 'Diploma', recipientName: '{{recipient_name}}', description: 'x' },
      seal: { style: 'none', position: 'bottom-right' }, signature: { name: 'A', title: 'Dean' },
    };
    const dsl = normalizeDsl(good);
    expect(dsl.header?.institutionName).toBe('Right School');
    expect(dsl.body?.title).toBe('Diploma');
    expect(dsl.typography).toEqual({ pair: 'sans-modern' });
    expect(dsl.seal?.style).toBe('none');
    expect(dsl.signature?.title).toBe('Dean');
  });

  it('handles the other shapes the live model produced', () => {
    // title at the top level, recipient as an object, text instead of description
    const a = normalizeDsl({
      title: 'Certificate of Completion', subtitle: 'Project Management',
      recipient: { name: '{{recipient_name}}', label: 'This is to certify that' },
      body: { text: 'has successfully completed the course.', date: '' },
      signature: { name: 'Mr Diploma', title: 'Director of Nordlys Academy' },
      typography: 'serif-classic', composition: 'classic-stack', layout: { orientation: 'landscape' },
    });
    expect(a.body).toMatchObject({ title: 'Certificate of Completion', recipientName: '{{recipient_name}}', preText: 'This is to certify that', description: 'has successfully completed the course.' });
    // nothing names the institution: that must be reported, not guessed
    expect(missingEssentials(a)).toEqual(['header.institutionName']);

    // institution only as the header's subtitle and the signer's organisation
    const b = normalizeDsl({
      header: { title: 'Certificate of Completion', subtitle: 'Nordlys Academy' },
      body: { recipientName: '{{recipient_name}}', courseName: 'Project Management', description: 'x' },
      signature: { name: 'Mr Diploma', title: 'Program Director', organization: 'Nordlys Academy' },
    });
    expect(b.header?.institutionName).toBe('Nordlys Academy');
    expect(b.header?.subtitle).toBeUndefined();
    expect(b.body?.title).toBe('Certificate of Completion');
    expect(missingEssentials(b)).toEqual([]);
  });

  it('falls back to the brand name for the institution', () => {
    expect(normalizeDsl({ brand: { name: 'Brand Co' }, body: { title: 'T' } }).header?.institutionName).toBe('Brand Co');
  });

  it('reports what is still missing', () => {
    expect(missingEssentials(normalizeDsl({ body: { description: 'only text' } }))).toEqual(['header.institutionName', 'body.title']);
    expect(missingEssentials(normalizeDsl({ header: { institutionName: '  ' }, body: { title: 'T' } }))).toEqual(['header.institutionName']);
    expect(missingEssentials(normalizeDsl(null))).toEqual(['header.institutionName', 'body.title']);
    expect(missingEssentials(normalizeDsl('not json'))).toHaveLength(2);
  });
});
