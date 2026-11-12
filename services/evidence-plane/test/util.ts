import { spawn } from 'node:child_process';
export function execa(
    cmd: string,
    args: string[],
): Promise<{ code: number; stdout: string; stderr: string }> {
    return new Promise((resolve) => {
        const p = spawn(cmd, args, {
            cwd: process.cwd(),
            env: { ...process.env, PATH: `/opt/homebrew/opt/node@22/bin:${process.env.PATH}` },
        });
        let stdout = '',
            stderr = '';
        p.stdout.on('data', (d) => (stdout += d));
        p.stderr.on('data', (d) => (stderr += d));
        p.on('close', (code) => resolve({ code: code ?? -1, stdout, stderr }));
    });
}
