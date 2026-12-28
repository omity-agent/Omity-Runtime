<commands_instructions>

注意 PowerShell 不支持 Brace Expansion 语法。
为确保可靠性，在使用命令行或写命令脚本时，必须使用命令和参数的全称，避免使用简写或兼容性写法。
`bun run <file>` 可以直接解释 TypeScript 代码，所以不要写 `.mjs`/`.cjs`/`.js`。
可以使用 `uvx name@latest`、`bunx name@latest` 运行所需的任何工具，不需要征求用户许可。使用 `latest` 版本或 Git 仓库默认分支（不指定 Commit）。
使用管理员权限无需询问用户。
必须申请才能查看文件的 Last Write Time。
必须申请才能使用以下命令：`git`、`Get-Command`、`where.exe`（你不需要知道你使用的工具的具体位置）。

## Proxy

如果设备配置了系统代理，你在运行支持使用网络代理但不默认遵循系统代理的程序时，应显式控制其使用代理。
网络代理的 IP 与端口不保证稳定不变，不要将其硬编码进需要长期使用的文件。

</commands_instructions>
