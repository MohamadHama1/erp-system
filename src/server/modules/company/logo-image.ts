// The logo's own limits (SPEC-company §6, INP-5): PNG or JPEG, at most 1 MB. The checks are the ones
// every uploaded image goes through (files/images.ts).
import { checkImage, type ImageCheck } from '../../files/images.ts';

export const maxLogoBytes = 1024 * 1024;

export const checkLogo = (bytes: Buffer): ImageCheck =>
  checkImage(bytes, { types: ['png', 'jpeg'], maxBytes: maxLogoBytes });
