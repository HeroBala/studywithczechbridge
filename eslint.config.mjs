export default [
  {
    files: ['frontend/js/marketplace.js', 'frontend/js/admin-marketplace.js'],
    languageOptions: {
      ecmaVersion: 2020,
      sourceType: 'script',
      globals: {
        window: 'readonly',
        document: 'readonly',
        localStorage: 'readonly',
        fetch: 'readonly',
        URL: 'readonly',
        URLSearchParams: 'readonly',
        FileReader: 'readonly',
        Blob: 'readonly',
        confirm: 'readonly',
        setTimeout: 'readonly',
        clearTimeout: 'readonly',
        setInterval: 'readonly',
        clearInterval: 'readonly',
        requestAnimationFrame: 'readonly',
        IntersectionObserver: 'readonly',
        navigator: 'readonly',
        gsap: 'readonly',
        ScrollTrigger: 'readonly',
        fbInit: 'readonly',
        getSession: 'readonly',
        getMemoryAdminSession: 'readonly',
        setMemoryAdminSession: 'readonly',
        switchTab: 'readonly'
      }
    },
    rules: {
      'no-unused-vars': ['warn', { argsIgnorePattern: '^_' }],
      'no-undef': 'error',
      'no-redeclare': 'error'
    }
  }
];
