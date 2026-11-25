export function npmInvocation(
  args: readonly string[],
  options?: { env?: Record<string, string | undefined>; platform?: NodeJS.Platform }
): { command: string; args: string[]; shell: boolean };
