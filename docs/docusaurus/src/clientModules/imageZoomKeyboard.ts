/**
 * Keyboard support for docusaurus-plugin-image-zoom (medium-zoom), which opens only
 * on pointer click and does not restore focus. Zoomable images become focusable
 * buttons that open with Enter or Space; focus returns to the image on close.
 */
export const ZOOM_IMAGE_SELECTOR = '.markdown :not(em) > img';

const ENHANCED_ATTRIBUTE = 'data-zoom-keyboard';
// medium-zoom marks the images it has attached to with this class.
const ZOOM_ATTACHED_CLASS = 'medium-zoom-image';

const pendingOpens = new WeakSet<HTMLImageElement>();

function zoomLabel(image: HTMLImageElement): string {
  const alt = image.getAttribute('alt')?.trim();
  return alt ? `Zoom image: ${alt}` : 'Zoom image';
}

/**
 * The zoom plugin attaches medium-zoom about a second after each route update, so a
 * key press that arrives earlier is held until the image is attached, and is then
 * honoured only if the image still has focus.
 */
function openZoom(image: HTMLImageElement): void {
  if (image.classList.contains(ZOOM_ATTACHED_CLASS)) {
    image.click();
    return;
  }
  if (pendingOpens.has(image)) {
    return;
  }
  pendingOpens.add(image);
  const observer = new MutationObserver(() => {
    if (!image.classList.contains(ZOOM_ATTACHED_CLASS)) {
      return;
    }
    observer.disconnect();
    pendingOpens.delete(image);
    if (document.activeElement === image) {
      image.click();
    }
  });
  observer.observe(image, { attributes: true, attributeFilter: ['class'] });
}

export function enhanceZoomableImages(root: ParentNode = document): number {
  let count = 0;
  root.querySelectorAll<HTMLImageElement>(ZOOM_IMAGE_SELECTOR).forEach((image) => {
    // Linked images (such as badges) keep link semantics; a nested button would be invalid.
    if (image.hasAttribute(ENHANCED_ATTRIBUTE) || image.closest('a')) {
      return;
    }
    image.setAttribute(ENHANCED_ATTRIBUTE, '');
    image.setAttribute('tabindex', '0');
    image.setAttribute('role', 'button');
    image.setAttribute('aria-label', zoomLabel(image));
    image.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        openZoom(image);
      }
    });
    image.addEventListener('medium-zoom:closed', () => {
      image.focus();
    });
    count += 1;
  });
  return count;
}

export function onRouteDidUpdate(): void {
  if (typeof document !== 'undefined') {
    enhanceZoomableImages();
  }
}
