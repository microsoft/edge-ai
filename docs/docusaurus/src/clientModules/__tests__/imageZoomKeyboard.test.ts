import '@testing-library/jest-dom';
import { fireEvent, screen } from '@testing-library/react';
import { axe, toHaveNoViolations } from 'jest-axe';
import { ZOOM_IMAGE_SELECTOR, enhanceZoomableImages, onRouteDidUpdate } from '../imageZoomKeyboard';

expect.extend(toHaveNoViolations);

function mountMarkdown(html: string): HTMLElement {
  const root = document.createElement('div');
  root.innerHTML = `<main><article class="markdown">${html}</article></main>`;
  document.body.appendChild(root);
  return root;
}

afterEach(() => {
  document.body.innerHTML = '';
});

describe('enhanceZoomableImages', () => {
  it('turns markdown images into focusable buttons named from their alt text', () => {
    mountMarkdown('<p><img src="/a.png" alt="Architecture diagram"></p>');

    expect(enhanceZoomableImages()).toBe(1);

    const image = screen.getByRole('button', { name: 'Zoom image: Architecture diagram' });
    expect(image.tagName).toBe('IMG');
    expect(image).toHaveAttribute('tabindex', '0');
    expect(image).toHaveAttribute('data-zoom-keyboard');
  });

  it('uses a generic name when the image has no meaningful alt text', () => {
    mountMarkdown('<p><img src="/a.png" alt="   "></p><p><img src="/b.png"></p>');

    expect(enhanceZoomableImages()).toBe(2);
    expect(screen.getAllByRole('button', { name: 'Zoom image' })).toHaveLength(2);
  });

  it.each(['Enter', ' '])('opens the zoom with the %p key', (key) => {
    mountMarkdown('<p><img class="medium-zoom-image" src="/a.png" alt="Chart"></p>');
    enhanceZoomableImages();
    const image = screen.getByRole('button', { name: 'Zoom image: Chart' });
    const onClick = jest.fn();
    image.addEventListener('click', onClick);

    const notCancelled = fireEvent.keyDown(image, { key });

    expect(onClick).toHaveBeenCalledTimes(1);
    expect(notCancelled).toBe(false);
  });

  it('holds a key press until medium-zoom attaches, then opens the focused image once', async () => {
    mountMarkdown('<p><img src="/a.png" alt="Chart"></p>');
    enhanceZoomableImages();
    const image = screen.getByRole('button', { name: 'Zoom image: Chart' });
    const onClick = jest.fn();
    image.addEventListener('click', onClick);
    image.focus();

    expect(fireEvent.keyDown(image, { key: 'Enter' })).toBe(false);
    fireEvent.keyDown(image, { key: ' ' });
    expect(onClick).not.toHaveBeenCalled();

    image.classList.add('medium-zoom-image');
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('drops a held key press when focus has moved on before medium-zoom attaches', async () => {
    mountMarkdown('<p><img src="/a.png" alt="Chart"></p>');
    enhanceZoomableImages();
    const image = screen.getByRole('button', { name: 'Zoom image: Chart' });
    const onClick = jest.fn();
    image.addEventListener('click', onClick);
    image.focus();
    fireEvent.keyDown(image, { key: 'Enter' });

    image.blur();
    image.classList.add('medium-zoom-image');
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(onClick).not.toHaveBeenCalled();
  });

  it('ignores other keys', () => {
    mountMarkdown('<p><img src="/a.png" alt="Chart"></p>');
    enhanceZoomableImages();
    const image = screen.getByRole('button', { name: 'Zoom image: Chart' });
    const onClick = jest.fn();
    image.addEventListener('click', onClick);

    expect(fireEvent.keyDown(image, { key: 'a' })).toBe(true);
    expect(onClick).not.toHaveBeenCalled();
  });

  it('skips linked images, images outside markdown, and images inside emphasis', () => {
    const root = mountMarkdown(
      '<p><a href="/badge"><img src="/badge.svg" alt="Build badge"></a></p><p><em><img src="/e.png" alt="Inline"></em></p>',
    );
    const outside = document.createElement('img');
    outside.alt = 'Outside';
    root.appendChild(outside);

    expect(enhanceZoomableImages()).toBe(0);
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByRole('link', { name: 'Build badge' })).toBeInTheDocument();
    expect(ZOOM_IMAGE_SELECTOR).toBe('.markdown :not(em) > img');
  });

  it('is idempotent and adds a single key handler per image', () => {
    mountMarkdown('<p><img class="medium-zoom-image" src="/a.png" alt="Chart"></p>');
    expect(enhanceZoomableImages()).toBe(1);
    expect(enhanceZoomableImages()).toBe(0);

    const image = screen.getByRole('button', { name: 'Zoom image: Chart' });
    const onClick = jest.fn();
    image.addEventListener('click', onClick);
    fireEvent.keyDown(image, { key: 'Enter' });
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('limits enhancement to the given root', () => {
    mountMarkdown('<p><img src="/a.png" alt="First"></p>');
    const second = mountMarkdown('<p><img src="/b.png" alt="Second"></p>');

    expect(enhanceZoomableImages(second)).toBe(1);
    expect(screen.getAllByRole('button')).toHaveLength(1);
    expect(screen.getByRole('button')).toHaveAccessibleName('Zoom image: Second');
  });

  it('returns focus to the image when the zoom closes', () => {
    mountMarkdown('<p><img src="/a.png" alt="Chart"></p>');
    enhanceZoomableImages();
    const image = screen.getByRole('button', { name: 'Zoom image: Chart' });
    const elsewhere = document.createElement('button');
    elsewhere.textContent = 'Elsewhere';
    document.body.appendChild(elsewhere);
    elsewhere.focus();
    expect(image).not.toHaveFocus();

    image.dispatchEvent(new Event('medium-zoom:closed'));

    expect(image).toHaveFocus();
  });

  it('has no accessibility violations after enhancement', async () => {
    const root = mountMarkdown(
      '<h1>Page</h1><p><img src="/a.png" alt="Chart"></p><p><a href="/x"><img src="/b.png" alt="Badge"></a></p>',
    );
    enhanceZoomableImages();
    expect(await axe(root)).toHaveNoViolations();
  });
});

describe('onRouteDidUpdate', () => {
  it('enhances the images on the new page', () => {
    mountMarkdown('<p><img src="/a.png" alt="Chart"></p>');

    onRouteDidUpdate();

    expect(screen.getByRole('button', { name: 'Zoom image: Chart' })).toBeInTheDocument();
  });
});
