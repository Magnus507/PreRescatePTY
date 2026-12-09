import { describe, it, expect, beforeEach, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { mockPrisma } from '../helpers/mock-prisma'
import { resetAllMocks } from '../helpers/reset-mocks'
import { createMockSession } from '../helpers/mock-auth'

// ─── Mocks ──────────────────────────────────────────────────────────────────

vi.mock('next-auth', () => ({
  getServerSession: vi.fn(),
}))

vi.mock('@/lib/auth', () => ({
  authOptions: {},
}))

vi.mock('@/lib/prisma', () => ({
  prisma: mockPrisma,
}))

const mockOptimizeAndUploadImage = vi.hoisted(() => vi.fn())
const mockRateLimit = vi.hoisted(() => vi.fn())
const mockGetClientIp = vi.hoisted(() => vi.fn())
const mockCleanupUploadedObject = vi.hoisted(() => vi.fn())
const mockFreshSession = vi.hoisted(() => vi.fn())

vi.mock('@/lib/rbac', () => ({
  requireFreshSession: mockFreshSession,
  GENERAL_ADMIN_ROLES: ['admin', 'superadmin'],
  requiresAdminMfa: (isAdmin: boolean, enabled: boolean) => isAdmin && !enabled && process.env.ADMIN_MFA_ENFORCEMENT_ENABLED === 'true',
}))

vi.mock('@/lib/storage-utils', () => ({
  optimizeAndUploadImage: mockOptimizeAndUploadImage,
}))

vi.mock('@/lib/rateLimit', () => ({
  rateLimit: mockRateLimit,
}))

vi.mock('@/lib/request-ip', () => ({
  getClientIp: mockGetClientIp,
}))

vi.mock('@/lib/storage-cleanup-outbox', () => ({
  cleanupUploadedObjectOrRecordOrphan: mockCleanupUploadedObject,
}))

// ─── Imports after mocks ────────────────────────────────────────────────────
import { POST } from '@/app/api/upload/route'
import { getServerSession } from 'next-auth'

// ─── Helpers ────────────────────────────────────────────────────────────────

const TEST_USER_ID = 'test-user-1'

/**
 * A minimal JPEG buffer with valid magic bytes (FF D8 FF).
 */
function createMinimalJpegBuffer(): Buffer {
  return Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01])
}

/**
 * A buffer with invalid magic bytes (plain text).
 */
function createInvalidMagicBuffer(): Buffer {
  return Buffer.from([0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00])
}

/**
 * Helper to create a FormData-based POST request.
 * Uses Blob which is available in Node 18+ with vitest.
 */
function createUploadRequest(
  overrides: {
    fileBuffer?: Buffer
    mimeType?: string
    fileName?: string
    fileSize?: number
    bucket?: string
    type?: string
    profileId?: string
  } = {}
): NextRequest {
  const buffer = overrides.fileBuffer ?? createMinimalJpegBuffer()
  const mimeType = overrides.mimeType ?? 'image/jpeg'
  const fileName = overrides.fileName ?? 'test.jpg'
  const fileSize = overrides.fileSize ?? buffer.length

  const body = new FormData()

  // Create a Blob with the buffer data
  // To simulate a specific file size, pad the buffer to the desired size
  const paddedBuffer = new Uint8Array(fileSize)
  paddedBuffer.set(new Uint8Array(buffer))
  const blob = new Blob([paddedBuffer], { type: mimeType })

  body.append('file', blob, fileName)

  if (overrides.bucket) body.append('bucket', overrides.bucket)
  if (overrides.type) body.append('type', overrides.type)
  if (overrides.profileId) body.append('profileId', overrides.profileId)

  return new NextRequest('http://localhost/api/upload', {
    method: 'POST',
    body,
  })
}

/**
 * Sets up default mocks for a successful upload scenario.
 */
function createRawProfileUploadRequest(profileId = 'target-profile-id'): NextRequest {
  const buffer = createMinimalJpegBuffer()
  return new NextRequest('http://localhost/api/upload', {
    method: 'POST',
    headers: {
      'content-type': 'image/jpeg',
      'x-prerescate-upload': 'raw-profile-photo',
      'x-profile-id': profileId,
      'x-file-name': 'profile.jpg',
    },
    body: new Uint8Array(buffer),
  })
}

async function createMalformedBoundaryUploadRequest(): Promise<NextRequest> {
  const valid = createUploadRequest()
  const body = await valid.arrayBuffer()

  return new NextRequest('http://localhost/api/upload', {
    method: 'POST',
    headers: {
      'content-type': 'multipart/form-data; boundary=',
    },
    body: new Uint8Array(body),
  })
}

function setupDefaultMocks() {
  vi.mocked(getServerSession).mockResolvedValue(
    createMockSession({ id: TEST_USER_ID, role: 'owner' }) as never
  )
  mockFreshSession.mockResolvedValue({ authorized: true, current: {
    id: TEST_USER_ID, role: 'owner', accountId: 'test-account', isAdmin: true, adminRole: 'admin', mfaEnabled: true,
  } })
  mockGetClientIp.mockReturnValue('127.0.0.1')
  mockRateLimit.mockResolvedValue({ allowed: true, remaining: 19, resetAt: Date.now() + 900000 })
  mockOptimizeAndUploadImage.mockResolvedValue('/api/image-proxy?bucket=general&path=test.webp')
}

// ─── Tests ──────────────────────────────────────────────────────────────────

describe('POST /api/upload', () => {
  beforeEach(() => {
    resetAllMocks()
    mockOptimizeAndUploadImage.mockReset()
    mockRateLimit.mockReset()
    mockGetClientIp.mockReset()
    mockCleanupUploadedObject.mockReset()
    mockFreshSession.mockReset()
    vi.unstubAllEnvs()
    mockCleanupUploadedObject.mockResolvedValue({ cleaned: true, recorded: false })
  })

  // ─── Auth ───────────────────────────────────────────────────────────────

  it('1. returns 401 without an authenticated session', async () => {
    vi.mocked(getServerSession).mockResolvedValue(null)

    const req = createUploadRequest()
    const res = await POST(req)
    const json = await res.json()

    expect(res.status).toBe(401)
    expect(json.error).toMatch(/autorizado/i)
  })

  // ─── Rate limit ─────────────────────────────────────────────────────────

  it('2. returns 429 when rate limit denies the request', async () => {
    setupDefaultMocks()
    mockRateLimit.mockResolvedValue({ allowed: false, remaining: 0, resetAt: Date.now() + 900000 })

    const req = createUploadRequest()
    const res = await POST(req)
    const json = await res.json()

    expect(res.status).toBe(429)
    expect(json.error).toMatch(/demasiadas|intenta/i)
  })

  // ─── Missing file ───────────────────────────────────────────────────────

  it('3. returns 400 when no file is provided', async () => {
    setupDefaultMocks()
    const body = new FormData()
    const req = new NextRequest('http://localhost/api/upload', { method: 'POST', body })
    const res = await POST(req)
    const json = await res.json()

    expect(res.status).toBe(400)
    expect(json.error).toMatch(/archivo/i)
  })

  // ─── Invalid bucket ─────────────────────────────────────────────────────

  it('4. returns 400 when bucket is not allowed', async () => {
    setupDefaultMocks()

    const req = createUploadRequest({ bucket: 'invalid-bucket' })
    const res = await POST(req)
    const json = await res.json()

    expect(res.status).toBe(400)
    expect(json.error).toMatch(/destino|carga/i)
  })

  // ─── Unsupported MIME type ──────────────────────────────────────────────

  it('5. returns 400 for unsupported MIME type', async () => {
    setupDefaultMocks()

    const req = createUploadRequest({ mimeType: 'image/gif' })
    const res = await POST(req)
    const json = await res.json()

    expect(res.status).toBe(400)
    expect(json.error).toMatch(/imagenes|jpg|png|webp/i)
  })

  // ─── File too large ─────────────────────────────────────────────────────

  it('6. returns 400 when file size exceeds 5 MB', async () => {
    setupDefaultMocks()

    const req = createUploadRequest({ fileSize: 6 * 1024 * 1024 }) // 6MB
    const res = await POST(req)
    const json = await res.json()

    expect(res.status).toBe(400)
    expect(json.error).toMatch(/limite|5mb/i)
  })

  // ─── Magic bytes mismatch ───────────────────────────────────────────────

  it('7. returns 400 when MIME claims JPEG/PNG/WebP but magic bytes do not match', async () => {
    setupDefaultMocks()

    const req = createUploadRequest({
      mimeType: 'image/jpeg',
      fileBuffer: createInvalidMagicBuffer(),
    })
    const res = await POST(req)
    const json = await res.json()

    expect(res.status).toBe(400)
    expect(json.error).toMatch(/archivo inválido|contenido no corresponde/i)
  })

  // ─── Generic 500 safe response ──────────────────────────────────────────

  it('8. returns 500 with a generic safe response when optimizeAndUploadImage throws', async () => {
    setupDefaultMocks()
    mockOptimizeAndUploadImage.mockRejectedValue(new Error('Internal Sharp processing failure'))

    const req = createUploadRequest()
    const res = await POST(req)
    const json = await res.json()

    expect(res.status).toBe(500)

    // SECURITY: must not leak internal error details
    expect(json.error).not.toMatch(/supabase|bucket|storage|config/i)
    expect(json.error).not.toMatch(/error interno/i) // the original message
    expect(json.details).toBeUndefined()
    expect(json.stack).toBeUndefined()

    // Should return the safe generic message
    expect(json.error).toMatch(/procesar|imagen/i)
  })

  // ─── Happy path: general upload ─────────────────────────────────────────

  it('9. returns 200 for a valid general image upload', async () => {
    setupDefaultMocks()
    mockOptimizeAndUploadImage.mockResolvedValue('/api/image-proxy?bucket=general&path=test.webp')

    const req = createUploadRequest()
    const res = await POST(req)
    const json = await res.json()

    expect(res.status).toBe(200)
    expect(json.url).toBeDefined()
    expect(json.url).toMatch(/api\/image-proxy/)
    expect(mockOptimizeAndUploadImage).toHaveBeenCalled()
  })

  it('rejects a revoked session before public upload', async () => {
    setupDefaultMocks()
    mockFreshSession.mockResolvedValue({ authorized: false, response: new Response(null, { status: 401 }) })
    expect((await POST(createUploadRequest())).status).toBe(401)
    expect(mockOptimizeAndUploadImage).not.toHaveBeenCalled()
  })

  it('blocks arbitrary public uploads by personal users', async () => {
    setupDefaultMocks()
    mockFreshSession.mockResolvedValue({ authorized: true, current: {
      id: TEST_USER_ID, role: 'owner', accountId: 'personal-account', isAdmin: false, adminRole: null, mfaEnabled: false,
    } })
    expect((await POST(createUploadRequest())).status).toBe(403)
    expect(mockOptimizeAndUploadImage).not.toHaveBeenCalled()
  })

  it.each([true, false])('enforces commercial upload MFA (enrolled: %s)', async mfaEnabled => {
    setupDefaultMocks()
    vi.stubEnv('ADMIN_MFA_ENFORCEMENT_ENABLED', 'true')
    mockFreshSession.mockResolvedValue({ authorized: true, current: {
      id: TEST_USER_ID, role: 'owner', accountId: 'test-account', isAdmin: true, adminRole: 'admin', mfaEnabled,
    } })
    expect((await POST(createUploadRequest({ type: 'drop', bucket: 'general' }))).status).toBe(mfaEnabled ? 200 : 403)
    expect(mockOptimizeAndUploadImage).toHaveBeenCalledTimes(mfaEnabled ? 1 : 0)
  })

  it.each([
    ['owner', true, 200],
    ['owner', false, 403],
    ['member', true, 403],
  ])('scopes corporate logo upload by role and organization (role %s, organization %s)', async (role, organization, expected) => {
    setupDefaultMocks()
    mockFreshSession.mockResolvedValue({ authorized: true, current: {
      id: TEST_USER_ID, role, accountId: 'test-account', isAdmin: false, adminRole: null, mfaEnabled: false,
    } })
    mockPrisma.organization.findFirst.mockResolvedValue(organization ? { id: 'org-1' } as never : null)
    const res = await POST(createUploadRequest({ type: 'logo', bucket: 'general' }))
    expect(res.status).toBe(expected)
    expect(mockOptimizeAndUploadImage).toHaveBeenCalledTimes(expected === 200 ? 1 : 0)
    if (role === 'owner') expect(mockPrisma.organization.findFirst).toHaveBeenCalledWith({
      where: { accountId: 'test-account' }, select: { id: true },
    })
  })

  // ─── Happy path: profile upload with ownership check ────────────────────

  it('10. returns 200 for a valid profile image upload and updates profile photoUrl only when ownership is valid', async () => {
    setupDefaultMocks()
    mockOptimizeAndUploadImage.mockResolvedValue('/api/image-proxy?bucket=profile-photos&path=profile.webp')

    // Mock the ownership check: user and profile share the same accountId
    const testUser = { accountId: 'test-account' }
    const testProfile = { id: 'target-profile-id', accountId: 'test-account', photoUrl: null }
    mockPrisma.user.findUnique.mockResolvedValue(testUser as never)
    mockPrisma.profile.findUnique.mockResolvedValue(testProfile as never)
    mockPrisma.profile.updateMany.mockResolvedValue({ count: 1 } as never)

    const req = createUploadRequest({
      type: 'profile',
      profileId: 'target-profile-id',
    })
    const res = await POST(req)
    const json = await res.json()

    expect(res.status).toBe(200)
    expect(json.url).toBeDefined()
    expect(json.url).toMatch(/api\/image-proxy/)

    // Verify ownership check was performed
    expect(mockPrisma.user.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: TEST_USER_ID } })
    )
    expect(mockPrisma.profile.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'target-profile-id' } })
    )

    // Verify profile photoUrl was updated (ownership matched)
    expect(mockPrisma.profile.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'target-profile-id', accountId: 'test-account', photoUrl: null },
        data: expect.objectContaining({ photoUrl: expect.any(String) }),
      })
    )
  })

  it('11. accepts raw profile-photo uploads without multipart parsing and updates the owned profile', async () => {
    setupDefaultMocks()
    mockOptimizeAndUploadImage.mockResolvedValue('/api/image-proxy?bucket=profile-photos&path=raw-profile.webp')
    mockPrisma.user.findUnique.mockResolvedValue({ accountId: 'test-account' } as never)
    mockPrisma.profile.findUnique.mockResolvedValue({ id: 'target-profile-id', accountId: 'test-account', photoUrl: null } as never)
    mockPrisma.profile.updateMany.mockResolvedValue({ count: 1 } as never)

    const res = await POST(createRawProfileUploadRequest())
    const json = await res.json()

    expect(res.status).toBe(200)
    expect(json.url).toMatch(/api\/image-proxy/)
    expect(mockOptimizeAndUploadImage).toHaveBeenCalledWith(
      expect.any(Buffer),
      'profile-photos',
      expect.stringContaining(`${TEST_USER_ID}/profile_`),
      expect.objectContaining({ width: 400, height: 400, quality: 80 })
    )
    expect(mockPrisma.profile.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'target-profile-id', accountId: 'test-account', photoUrl: null },
        data: expect.objectContaining({ photoUrl: expect.any(String) }),
      })
    )
  })

  it('12. recovers multipart uploads when the boundary header is empty but the payload boundary is valid', async () => {
    setupDefaultMocks()
    mockOptimizeAndUploadImage.mockResolvedValue('/api/image-proxy?bucket=general&path=recovered.webp')

    const req = await createMalformedBoundaryUploadRequest()
    const res = await POST(req)
    const json = await res.json()

    expect(res.status).toBe(200)
    expect(json.url).toMatch(/api\/image-proxy/)
    expect(mockOptimizeAndUploadImage).toHaveBeenCalled()
  })

  it('13. cleans only the losing upload when the profile changes concurrently', async () => {
    setupDefaultMocks()
    mockOptimizeAndUploadImage.mockResolvedValue('/api/image-proxy?bucket=profile-photos&path=profile.webp')
    mockPrisma.user.findUnique.mockResolvedValue({ accountId: 'test-account' } as never)
    mockPrisma.profile.findUnique.mockResolvedValue({ id: 'target-profile-id', accountId: 'test-account', photoUrl: null } as never)
    mockPrisma.profile.updateMany.mockResolvedValue({ count: 0 } as never)
    const res = await POST(createUploadRequest({ type: 'profile', profileId: 'target-profile-id' }))
    expect(res.status).toBe(409)
    expect(mockCleanupUploadedObject).toHaveBeenCalledTimes(1)
    expect(mockCleanupUploadedObject).toHaveBeenCalledWith(
      '/api/image-proxy?bucket=profile-photos&path=profile.webp',
      expect.objectContaining({ actorUserId: TEST_USER_ID })
    )
  })

  it('14. denies a foreign profile before uploading bytes', async () => {
    setupDefaultMocks()
    mockPrisma.user.findUnique.mockResolvedValue({ accountId: 'test-account' } as never)
    mockPrisma.profile.findUnique.mockResolvedValue({ id: 'target-profile-id', accountId: 'foreign-account', photoUrl: null } as never)
    const res = await POST(createUploadRequest({ type: 'profile', profileId: 'target-profile-id' }))
    expect(res.status).toBe(403)
    expect(mockOptimizeAndUploadImage).not.toHaveBeenCalled()
  })

  it('15. preserves a potentially committed object after an indeterminate database failure', async () => {
    setupDefaultMocks()
    mockPrisma.user.findUnique.mockResolvedValue({ accountId: 'test-account' } as never)
    mockPrisma.profile.findUnique.mockResolvedValue({ id: 'target-profile-id', accountId: 'test-account', photoUrl: null } as never)
    mockPrisma.profile.updateMany.mockRejectedValue(new Error('DATABASE_WRITE_FAILED'))
    expect((await POST(createRawProfileUploadRequest())).status).toBe(500)
    expect(mockCleanupUploadedObject).not.toHaveBeenCalled()
  })
})
