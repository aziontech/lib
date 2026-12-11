import type { ExternalImageService } from 'astro';
import { baseService } from 'astro/assets';

/**
 * Image service for pages rendered in an Azion Function, where Sharp does not run.
 *
 * `<Image>` and `getImage()` point straight at the original file, which the platform delivers from Object Storage
 * through the edge cache. Astro's passthrough service would send every image through the `/_image` endpoint of
 * the function instead: one invocation and one request back to the site per image, for the same bytes.
 */
const service: ExternalImageService = {
  validateOptions: baseService.validateOptions,
  getHTMLAttributes: baseService.getHTMLAttributes,
  getURL(options) {
    return typeof options.src === 'string' ? options.src : options.src.src;
  },
  // There is one file per image, so there are no candidates to list
  getSrcSet() {
    return [];
  },
};

export default service;
