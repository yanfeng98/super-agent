# Glossary

The shared vocabulary of this repository. Each entry gives one canonical English term, its Chinese name, and a definition; the owning document carries the rules and fields.

## Terms

**Repository** (仓库):
The versioned tree this project lives in.
仓库是本项目所在的版本化目录树。
_Avoid_: repo, checkout

**Markdown document** (Markdown 文档):
One file whose content is Markdown text and whose name ends in `.md`.
文件内容是 Markdown 文本、扩展名为 `.md` 的单个文件。
_Avoid_: doc, page

**Offline index** (离线索引):
A locally built, persisted record of the repository's searchable Markdown documents that search reads instead of scanning the working tree for every query.
本地构建并持久化的记录，覆盖仓库中可搜索的 Markdown 文档；搜索读取它，而不是每次查询都扫描工作区。
_Avoid_: search cache, database

**Search query** (搜索查询):
One or more keywords combined with AND.
一个或多个以 AND 组合的关键词。
_Avoid_: search string, pattern

**Keyword** (关键词):
One literal text term in a search query; matching ignores case and treats it as plain text rather than a pattern.
搜索查询中的一个字面文本词；匹配忽略大小写，按纯文本而非模式处理。
_Avoid_: token, search term

**Match** (命中):
A line that contains every keyword in the search query.
包含搜索查询中每个关键词的一行。
_Avoid_: hit, result
