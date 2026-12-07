const metadataMarker = '\n\n[AuraFinance Notes Metadata]\n';
const cellCharacterLimit = 50_000;

export function encodeSheetNote(
  notes: string | undefined,
  namespace: string,
  recordId: string,
  metadata?: unknown
): string {
  const original = notes ?? '';
  if (metadata === undefined) return original;

  const encoded = original + metadataMarker + JSON.stringify({
    version: 1,
    namespace,
    recordId,
    metadata,
  });
  if (encoded.length > cellCharacterLimit) {
    throw new Error('The notes and saved history exceed the Google Sheets limit of 50,000 characters.');
  }
  return encoded;
}

export function decodeSheetNote<T>(
  raw: unknown,
  namespace: string,
  recordId: string,
  validate: (value: unknown) => value is T
): { notes: string; metadata?: T } {
  const original = String(raw ?? '');
  const markerIndex = original.lastIndexOf(metadataMarker);
  if (markerIndex < 0) return { notes: original };

  try {
    const envelope = JSON.parse(original.slice(markerIndex + metadataMarker.length));
    if (
      envelope?.version === 1 &&
      envelope.namespace === namespace &&
      envelope.recordId === recordId &&
      validate(envelope.metadata)
    ) {
      return { notes: original.slice(0, markerIndex), metadata: envelope.metadata };
    }
  } catch {
    return { notes: original };
  }
  return { notes: original };
}
