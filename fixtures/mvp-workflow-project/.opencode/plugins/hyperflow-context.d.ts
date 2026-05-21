<!-- hyperflow-managed version=1 -->
/**
 * @status scaffolded
 * @version 1.0.0
 * @type plugin
 *
 * Purpose: HyperFlow context management plugin.
 */
declare const _default: {
    name: string;
    version: string;
    initialize(): void;
    hooks: {
        'context:load': () => void;
        'context:save': () => void;
        'context:compact': () => void;
    };
};
export default _default;
