<!-- hyperflow-managed version=1 -->
/**
 * @status scaffolded
 * @version 1.0.0
 * @type plugin
 *
 * Purpose: Core HyperFlow plugin for workflow orchestration.
 */
declare const _default: {
    name: string;
    version: string;
    initialize(): void;
    hooks: {
        'workflow:start': () => void;
        'workflow:end': () => void;
        'phase:change': () => void;
    };
};
export default _default;
