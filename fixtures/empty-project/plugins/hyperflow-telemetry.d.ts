<!-- hyperflow-managed version=1 -->
/**
 * @status scaffolded
 * @version 1.0.0
 * @type plugin
 *
 * Purpose: HyperFlow telemetry and analytics plugin.
 */
declare const _default: {
    name: string;
    version: string;
    initialize(): void;
    hooks: {
        'telemetry:track': () => void;
        'telemetry:report': () => void;
        'metric:record': () => void;
    };
};
export default _default;
