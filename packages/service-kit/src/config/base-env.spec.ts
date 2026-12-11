import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { internalUrls, missingInternalUrls } from './base-env.js';

describe('internalUrls', () => {
  it('declara solo las direcciones pedidas, con localhost por defecto', () => {
    const schema = z.object(internalUrls(['VENUES_INTERNAL_URL', 'LOYALTY_INTERNAL_URL']));
    expect(schema.parse({})).toEqual({
      VENUES_INTERNAL_URL: 'http://localhost:4102',
      LOYALTY_INTERNAL_URL: 'http://localhost:4104',
    });
    expect(schema.parse({ VENUES_INTERNAL_URL: 'http://venues:4102' }).VENUES_INTERNAL_URL).toBe(
      'http://venues:4102',
    );
  });

  it('rechaza una dirección que no es una URL', () => {
    const schema = z.object(internalUrls(['IDENTITY_INTERNAL_URL']));
    expect(schema.safeParse({ IDENTITY_INTERNAL_URL: 'identity' }).success).toBe(false);
  });
});

describe('missingInternalUrls', () => {
  const names = ['IDENTITY_INTERNAL_URL', 'VENUES_INTERNAL_URL'] as const;

  it('no dice nada si vienen todas', () => {
    expect(
      missingInternalUrls(names, {
        IDENTITY_INTERNAL_URL: 'http://identity:4101',
        VENUES_INTERNAL_URL: 'http://venues:4102',
      }),
    ).toEqual([]);
  });

  it('nombra las que faltan o están vacías en un solo mensaje', () => {
    expect(missingInternalUrls(names, { VENUES_INTERNAL_URL: ' ' })).toEqual([
      expect.stringMatching(/IDENTITY_INTERNAL_URL, VENUES_INTERNAL_URL/),
    ]);
  });
});
