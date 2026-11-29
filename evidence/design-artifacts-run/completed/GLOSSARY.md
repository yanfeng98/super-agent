# Glossary

The shared vocabulary of this repository. Each entry gives one canonical English term, its Chinese name, and a definition only; the owning document carries the rules and fields.

## Terms

**Repository** (仓库):
The versioned tree this project lives in.
仓库是本项目所在的版本化目录树。
_Avoid_: repo, checkout

**Markdown document** (Markdown 文档):
One file whose content is Markdown text and whose name ends in `.md`.
文件内容是 Markdown 文本、扩展名为 `.md` 的单个文件。
_Avoid_: doc, page

**Offline search** (离线搜索):
A search that runs entirely on the local machine without network access or an external service.
完全在本机运行、不访问网络、不依赖外部服务的搜索。
_Avoid_: online search, remote search

**Search index** (搜索索引):
Derived local data that makes document lines searchable.
使文档行可被检索的本地派生数据。
_Avoid_: database, cache

**Query** (查询):
One search request, made of one or more keywords.
一次搜索请求，由一个或多个关键词组成。
_Avoid_: search string, pattern

**Keyword** (关键词):
A literal string that a query is made of.
构成查询的字面字符串。
_Avoid_: search word, token

**Hit** (命中):
A document line that a search reports, identified by its document path and line number.
搜索报告的一行文档内容，由文档路径和行号标识。
_Avoid_: match, result
