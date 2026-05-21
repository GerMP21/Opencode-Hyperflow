<!-- hyperflow-managed version=1 -->
/**
 * @status scaffolded
 * @version 1.0.0
 * @type plugin
 *
 * Purpose: HyperFlow checkpoint management plugin.
 */
declare const _default: {
    name: string;
    version: string;
    initialize(): void;
    hooks: {
        'checkpoint:create': () => void;
        'checkpoint:restore': () => void;
        'checkpoint:list': () => void;
    };
};
export default _default;
