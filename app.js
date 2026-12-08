(() => {
  'use strict';

  document.documentElement.classList.add('js');

  const lazyImages = () => {
    document.querySelectorAll('img:not([loading])').forEach((image) => {
      image.loading = 'lazy';
      image.decoding = 'async';
    });
  };

  const improveLinks = () => {
    document.querySelectorAll('a[target="_blank"]:not([rel])').forEach((link) => {
      link.rel = 'noopener noreferrer';
    });
  };

  const improveForms = () => {
    document.querySelectorAll('input, textarea').forEach((control) => {
      if (!control.name && control.id) control.name = control.id;
    });
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      lazyImages();
      improveLinks();
      improveForms();
    }, { once: true });
  } else {
    lazyImages();
    improveLinks();
    improveForms();
  }
})();
