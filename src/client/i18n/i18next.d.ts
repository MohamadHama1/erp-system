// Type-checked translation keys: t('platform.nav.label') compiles, a mistyped key doesn't.
import 'i18next';
import type en from './en.json';

declare module 'i18next' {
  interface CustomTypeOptions {
    defaultNS: 'translation';
    resources: { translation: typeof en };
  }
}
