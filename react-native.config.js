module.exports = {
  dependency: {
    platforms: {
      android: {},
      ios: {
        scriptPhases: [
          {
            name: '[nodejs-mobile] Package Node.js project',
            path: './scripts/ios-package-project.sh',
            execution_position: 'after_compile',
            always_out_of_date: '1',
          },
        ],
      },
    },
  },
};
