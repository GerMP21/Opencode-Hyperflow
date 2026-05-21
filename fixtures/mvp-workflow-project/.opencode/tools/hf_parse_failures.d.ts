<!-- hyperflow-managed version=1 -->
/**
 * @status scaffolded
 * @version 1.0.0
 * @type tool
 *
 * Purpose: Parse test failure output into structured data.
 */
export interface ParsedFailure {
    test: string;
    file: string;
    line: number;
    message: string;
    stack: string;
}
export declare function parseFailures(_testOutput: string): Promise<ParsedFailure[]>;
