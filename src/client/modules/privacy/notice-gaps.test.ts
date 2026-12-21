import { describe, expect, it } from 'vitest';
import type { StaffNotice } from '../../../shared/privacy/notice.ts';
import { missingFrom } from './notice-gaps.ts';

const complete: StaffNotice = {
  company: {
    name: 'Bergmann Haustechnik GmbH',
    address: ['Lindenstraße 4', '50667 Köln'],
    privacyContact: 'datenschutz@bergmann-haustechnik.example',
  },
  country: 'DE',
  languages: ['de', 'en'],
  authority: {
    name: 'Landesbeauftragte für Datenschutz und Informationsfreiheit Nordrhein-Westfalen',
    address: ['Kavalleriestr. 2-4', '40213 Düsseldorf'],
    url: 'https://www.ldi.nrw.de/',
  },
  authorityList: 'https://www.datenschutzkonferenz-online.de/datenschutzaufsichtsbehoerden.html',
  sections: ['identity.account'],
};

describe('what the Owner’s note says is missing (SPEC-privacy §8.2)', () => {
  it('is nothing when the company details give the notice everything', () => {
    expect(missingFrom(complete)).toEqual([]);
  });

  it('names the address, the privacy contact and the federal state, in that order', () => {
    expect(
      missingFrom({
        ...complete,
        company: { ...complete.company, address: [], privacyContact: null },
        authority: null,
      }),
    ).toEqual(['missingAddress', 'missingContact', 'missingState']);
  });
});
