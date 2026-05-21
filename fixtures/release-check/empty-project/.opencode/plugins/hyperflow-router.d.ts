<!-- hyperflow-managed version=1 -->
/**
 * @status scaffolded
 * @version 1.0.0
 * @type plugin
 *
 * Purpose: HyperFlow routing plugin for command dispatch.
 */
declare const _default: {
    name: string;
    version: string;
    initialize(): void;
    hooks: {
        'command:register': () => void;
        'command:route': () => void;
        'command:complete': () => void;
    };
};
export default _default;
