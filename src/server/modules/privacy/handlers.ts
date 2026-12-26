// Every module's personal data handler, in one registry (SPEC-privacy §4). The app builds it once;
// the tests build the same one, to check that every table belongs to exactly one handler. A module
// that brings a table registers its handler here.
import type { AppConfig } from '../../config/env.ts';
import { createFieldCipher } from '../../security/field-crypto.ts';
import { calendarPersonalData } from '../calendar/personal-data.ts';
import { logoFiles } from '../company/logo-files.ts';
import { companyPersonalData } from '../company/personal-data.ts';
import { customersPersonalData } from '../customers/personal-data.ts';
import { createCustomerStore } from '../customers/store.ts';
import { financePersonalData } from '../finance/personal-data.ts';
import { createReceipts } from '../finance/receipts.ts';
import { notificationsPersonalData } from '../notifications/personal-data.ts';
import { createDocumentPdfs } from '../sales/pdfs.ts';
import { salesPersonalData } from '../sales/personal-data.ts';
import { staffPersonalData } from '../staff/personal-data.ts';
import { tasksPersonalData } from '../tasks/personal-data.ts';
import { createPersonalDataRegistry, type PersonalDataRegistry } from './registry.ts';
import type { PersonalDataHandler } from './types.ts';

/** Tables that hold nothing tied to a person, so no handler needs them (§4). */
export const tablesWithoutPersonalData = [
  'rate_limit_counters',
  'retired_workspaces',
  'job_runs',
] as const;

export function createPrivacyRegistry(
  config: Pick<AppConfig, 'dataKey' | 'storageDir'>,
  identity: PersonalDataHandler,
): PersonalDataRegistry {
  const registry = createPersonalDataRegistry(identity);
  const cipher = createFieldCipher(config.dataKey);
  registry.register(notificationsPersonalData);
  registry.register(
    companyPersonalData({
      cipher,
      files: logoFiles(config.storageDir),
    }),
  );
  registry.register(customersPersonalData(createCustomerStore(cipher)));
  registry.register(staffPersonalData(cipher));
  registry.register(tasksPersonalData);
  const pdfs = createDocumentPdfs({ cipher, storageDir: config.storageDir });
  registry.register(salesPersonalData({ cipher, pdfs }));
  registry.register(calendarPersonalData);
  registry.register(financePersonalData(createReceipts({ cipher, storageDir: config.storageDir })));
  return registry;
}
