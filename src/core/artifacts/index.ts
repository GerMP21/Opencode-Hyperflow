export { ArtifactRepository, type ArtifactRepositoryOptions, type MarkdownArtifact } from "./ArtifactRepository.js";
export { atomicWriteFile, atomicWriteJson } from "./atomic-writes.js";
export { appendAuditEvent } from "./audit-log.js";
export { backupPathFor, createBackup, originalPathFromBackup, restoreBackup } from "./backup.js";
export {
  allocateDeterministicId,
  artifactIdPrefixes,
  formatArtifactId,
  parseArtifactCounter,
  validateFilenameId,
  type ArtifactIdType
} from "./id-allocation.js";
export { LightweightLock, type LockOptions, type LockRecord } from "./lock.js";
