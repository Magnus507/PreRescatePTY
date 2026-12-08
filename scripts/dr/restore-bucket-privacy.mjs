// Historical backups must never reopen sensitive buckets. General and
// unknown buckets retain their recorded access mode.
export async function ensureRestoreBucketPrivacy(storage, bucket, existing, allowTargetObjects) {
  const desiredPublic = ['profile-photos', 'payment-proofs'].includes(bucket.name)
    ? false : bucket.public
  if (typeof desiredPublic !== 'boolean') throw new Error('Invalid bucket privacy in manifest')
  const options = {
    public: desiredPublic,
    fileSizeLimit: bucket.fileSizeLimit,
    allowedMimeTypes: bucket.allowedMimeTypes,
  }
  if (existing) {
    const { data, error } = await storage.from(bucket.name).list('', { limit: 1 })
    if (error) throw new Error('Unable to inspect target bucket: ' + bucket.name)
    if (data?.length && !allowTargetObjects) throw new Error('Target bucket is not empty: ' + bucket.name)
    if (existing.public !== desiredPublic) {
      const { error: updateError } = await storage.updateBucket(bucket.name, options)
      if (updateError) throw new Error('Unable to enforce target bucket privacy: ' + bucket.name)
    }
  } else {
    const { error } = await storage.createBucket(bucket.name, options)
    if (error) throw new Error('Unable to create target bucket: ' + bucket.name)
  }
  const { data: current, error } = await storage.getBucket(bucket.name)
  if (error || !current || current.public !== desiredPublic) {
    throw new Error('Target bucket privacy verification failed: ' + bucket.name)
  }
}
