module.exports = {
  apps: [
    {
      name: "sayan-api",
      cwd: __dirname,
      script: "dist/server.cjs",
      args: "--port 5000",
      env: {
        PORT: 5000,
        NODE_ENV: "production"
      },
      watch: false,
      autorestart: true,
      windowsHide: true,
      exec_mode: "fork",
      instances: 1,
      max_memory_restart: "500M"
    }
  ]
};
