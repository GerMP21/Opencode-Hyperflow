// hyperflow-managed version=1
/**
 * @status scaffolded
 * @version 1.0.0
 * @type plugin
 *
 * Purpose: HyperFlow permissions and safety plugin.
 */
export default {
    name: 'hyperflow-permissions',
    version: '1.0.0',
    initialize() {
        // TODO: Initialize permissions plugin
    },
    hooks: {
        'permission:check': () => { },
        'safety:boundary': () => { },
        'action:approve': () => { }
    }
};
//# sourceMappingURL=hyperflow-permissions.js.map