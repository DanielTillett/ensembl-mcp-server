# Unofficial Ensembl MCP server

Look up genes, transcripts and genomic regions and map coordinates between assemblies.

Record the species and assembly with each interval. A coordinate alone does not identify a unique region.

## Connect a client

Use Node.js 26 or later. Run these commands in the repository directory.

```sh
npm ci
npm test
```

Replace `/absolute/path/to` with the directory that contains your checkout. Add this entry to your client’s Model Context Protocol (MCP) configuration. The client starts the server over standard input and output.

```json
{
  "mcpServers": {
    "ensembl": {
      "command": "node",
      "args": [
        "/absolute/path/to/ensembl-mcp-server/build/index.js"
      ]
    }
  }
}
```

## Try a request

Select `lookup_gene` in your MCP client. Pass this JSON as the tool arguments.

```json
{
  "gene_id": "ENSG00000139618"
}
```

## Use with BioClaw

Set `ENSEMBL_MCP_SERVER_PATH` in BioClaw’s `.env` to the absolute path of this checkout. Run `npm run test:genomics` from BioClaw to check the [whole suite](https://github.com/DanielTillett/bioclaw/blob/main/docs/servers.md). Prepare the other servers in the suite first.

## Operation reference

The server exposes 19 tools and 19 operations.

These tools take arguments directly. Use `tools/list` for the full schema. A dash means that the schema has no required fields.

| Tool | Required fields |
| --- | --- |
| `lookup_gene` | `gene_id` |
| `get_transcripts` | `gene_id` |
| `search_genes` | `query` |
| `get_sequence` | `region` |
| `get_cds_sequence` | `transcript_id` |
| `translate_sequence` | `sequence` |
| `get_homologs` | `gene_id` |
| `get_gene_tree` | `gene_id` |
| `get_variants` | `region` |
| `get_variant_consequences` | `variants` |
| `get_regulatory_features` | `region` |
| `get_motif_features` | `region` |
| `get_xrefs` | `gene_id` |
| `map_coordinates` | `region`, `source_assembly`, `target_assembly` |
| `list_species` | — |
| `get_assembly_info` | — |
| `get_karyotype` | — |
| `batch_gene_lookup` | `gene_ids` |
| `batch_sequence_fetch` | `regions` |

## Read a resource

If your client supports MCP resources, call `resources/templates/list` to see the available templates. Replace the fields in braces with your values and use `resources/read` to retrieve a record.

- `ensembl://gene/{gene_id}`
- `ensembl://sequence/{region}`
- `ensembl://homologues/{gene_id}`

## Supported species

The server supports all species available in Ensembl, including:

- **Vertebrates**: Human, Mouse, Rat, Zebrafish, etc.
- **Plants**: Arabidopsis, Rice, Wheat, etc.
- **Fungi**: Yeast, etc.
- **Protists**: Various protist species
- **Metazoa**: Drosophila, C. elegans, etc.

Default species is `homo_sapiens` when not specified.

## Input formats

### Genomic Regions

- `chr1:1000000-2000000` - Standard format
- `1:1000000-2000000` - Without 'chr' prefix
- `ENSG00000139618` - Feature IDs

### Gene/Transcript IDs

- Ensembl IDs: `ENSG00000139618`, `ENST00000380152`
- Gene symbols: `BRCA2`, `TP53`
- RefSeq IDs: `NM_000059`

## Output formats

### Primary Formats

- **JSON**: Structured data (default for most tools)
- **FASTA**: Sequence data
- **GFF**: Genomic feature format

### Tree Formats

- **JSON**: Structured tree data
- **PhyloXML**: Rich phylogenetic format

## Error handling

Set the MCP client timeout to at least 120 seconds. Each call has a 110-second deadline shared by all pages, batch items and retries. Attempts normally allow 35 seconds. If a gene lookup times out, its second attempt can take up to 60 seconds. A third or fourth GET or batch lookup can use the remaining time.

The server retries temporary network errors and HTTP 408 responses up to twice. It also retries HTTP 500, 502, 503 and 504 responses. Read-only variant consequence queries allow up to two retries.

For those four server errors, GET requests and read-only batch gene lookups can retry up to three times using fresh connections. Retries start no earlier than 5, 25 and 65 seconds from the first attempt. A slow response counts towards the wait. All attempts share the original deadline.

If a transcript lookup encounters a temporary error, retries alternate between the single-gene endpoint and a batch lookup of the same gene. Both use the requested species and expanded transcript data. They share the same retry limit and deadline.

Cancelling a call stops pending requests and retries. Rate limits, responses with a `Retry-After` header, invalid input and certificate errors are returned without retrying.

## About Augmented Nature

This Ensembl MCP Server is developed by [Augmented Nature](https://augmentednature.ai), a company focused on building AI-powered tools for scientific research and discovery.

## Citation
If you use this project in your research or publications, please cite it as follows:

```bibtex
@misc{ensemblmcp2025,
author = {Moudather Chelbi},
title = {Ensembl MCP Server},
year = {2025},
howpublished = {https://github.com/Augmented-Nature/Ensembl-MCP-Server},
note = {Accessed: 2025-06-29}
}
```
