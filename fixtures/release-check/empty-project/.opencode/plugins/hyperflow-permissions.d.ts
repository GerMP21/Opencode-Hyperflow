<!-- hyperflow-managed version=1 -->
/**
 * @status scaffolded
 * @version 1.0.0
 * @type plugin
 *
 * Purpose: HyperFlow permissions and safety plugin.
 */
declare const _default: {
    name: string;
    version: string;
    initialize(): void;
    hooks: {
        'permission:check': () => void;
        'safety:boundary': () => void;
        'action:approve': () => void;
    };
};
export default _default;
