#!/usr/bin/env node
import type { Tool } from '@modelcontextprotocol/sdk/types.js';
import { AjvJsonSchemaValidator } from '@modelcontextprotocol/sdk/validation/ajv';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ErrorCode,
  ListResourcesRequestSchema,
  ListResourceTemplatesRequestSchema,
  ListToolsRequestSchema,
  McpError,
  ReadResourceRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import axios, { AxiosInstance } from 'axios';
import { ensemblAdapter, runEnsemblCall } from './requests.js';

// Type guards and validation functions
const isValidGeneArgs = (
  args: any
): args is { gene_id: string; species?: string; expand?: boolean; format?: string } => {
  return (
    typeof args === 'object' &&
    args !== null &&
    typeof args.gene_id === 'string' &&
    args.gene_id.length > 0 &&
    (args.species === undefined || typeof args.species === 'string') &&
    (args.expand === undefined || typeof args.expand === 'boolean') &&
    (args.format === undefined || args.format === 'json')
  );
};

const isValidSequenceArgs = (
  args: any
): args is { region: string; species?: string; format?: string; mask?: string; multiple_sequences?: boolean } => {
  return (
    typeof args === 'object' &&
    args !== null &&
    typeof args.region === 'string' &&
    args.region.length > 0 &&
    (args.species === undefined || typeof args.species === 'string') &&
    (args.format === undefined || ['json', 'fasta'].includes(args.format)) &&
    (args.mask === undefined || ['hard', 'soft'].includes(args.mask)) &&
    (args.multiple_sequences === undefined || typeof args.multiple_sequences === 'boolean')
  );
};

const isValidSearchArgs = (
  args: any
): args is { query: string; species?: string; feature?: string; biotype?: string; limit?: number } => {
  return (
    typeof args === 'object' &&
    args !== null &&
    typeof args.query === 'string' &&
    args.query.length > 0 &&
    (args.species === undefined || typeof args.species === 'string') &&
    (args.feature === undefined || ['gene', 'transcript'].includes(args.feature)) &&
    (args.biotype === undefined || typeof args.biotype === 'string') &&
    (args.limit === undefined || (typeof args.limit === 'number' && args.limit > 0 && args.limit <= 200))
  );
};

const isValidVariantArgs = (
  args: any
): args is { region: string; species?: string; format?: string; consequence_type?: string[] } => {
  return (
    typeof args === 'object' &&
    args !== null &&
    typeof args.region === 'string' &&
    args.region.length > 0 &&
    (args.species === undefined || typeof args.species === 'string') &&
    (args.format === undefined || ['json'].includes(args.format)) &&
    (args.consequence_type === undefined ||
     (Array.isArray(args.consequence_type) && args.consequence_type.every((c: any) => typeof c === 'string')))
  );
};

const isValidHomologArgs = (
  args: any
): args is { gene_id: string; species?: string; target_species?: string; type?: string; format?: string } => {
  return (
    typeof args === 'object' &&
    args !== null &&
    typeof args.gene_id === 'string' &&
    args.gene_id.length > 0 &&
    (args.species === undefined || typeof args.species === 'string') &&
    (args.target_species === undefined || typeof args.target_species === 'string') &&
    (args.type === undefined || ['orthologues', 'paralogues', 'all'].includes(args.type)) &&
    (args.format === undefined || ['json', 'xml'].includes(args.format))
  );
};

const isValidRegulatoryArgs = (
  args: any
): args is { region: string; species?: string; feature_type?: string; cell_type?: string } => {
  return (
    typeof args === 'object' &&
    args !== null &&
    typeof args.region === 'string' &&
    args.region.length > 0 &&
    (args.species === undefined || typeof args.species === 'string') &&
    (args.feature_type === undefined || typeof args.feature_type === 'string') &&
    (args.cell_type === undefined || typeof args.cell_type === 'string')
  );
};

const isValidXrefArgs = (
  args: any
): args is { gene_id: string; species?: string; external_db?: string; all_levels?: boolean } => {
  return (
    typeof args === 'object' &&
    args !== null &&
    typeof args.gene_id === 'string' &&
    args.gene_id.length > 0 &&
    (args.species === undefined || typeof args.species === 'string') &&
    (args.external_db === undefined || typeof args.external_db === 'string') &&
    (args.all_levels === undefined || typeof args.all_levels === 'boolean')
  );
};

const isValidBatchArgs = (
  args: any
): args is { gene_ids: string[]; species?: string; format?: string } => {
  return (
    typeof args === 'object' &&
    args !== null &&
    Array.isArray(args.gene_ids) &&
    args.gene_ids.length > 0 &&
    args.gene_ids.length <= 200 &&
    args.gene_ids.every((id: any) => typeof id === 'string' && id.length > 0) &&
    (args.species === undefined || typeof args.species === 'string') &&
    (args.format === undefined || ['json', 'xml'].includes(args.format))
  );
};

const isValidAssemblyArgs = (
  args: any
): args is { species?: string; bands?: boolean } => {
  return (
    typeof args === 'object' &&
    args !== null &&
    (args.species === undefined || typeof args.species === 'string') &&
    (args.bands === undefined || typeof args.bands === 'boolean')
  );
};

const isValidTranscriptArgs = (
  args: any
): args is { gene_id: string; species?: string; canonical_only?: boolean } => {
  return (
    typeof args === 'object' &&
    args !== null &&
    typeof args.gene_id === 'string' &&
    args.gene_id.length > 0 &&
    (args.species === undefined || typeof args.species === 'string') &&
    (args.canonical_only === undefined || typeof args.canonical_only === 'boolean')
  );
};

const isValidCdsArgs = (
  args: any
): args is { transcript_id: string; species?: string; format?: string } => {
  return (
    typeof args === 'object' &&
    args !== null &&
    typeof args.transcript_id === 'string' &&
    args.transcript_id.length > 0 &&
    (args.species === undefined || typeof args.species === 'string') &&
    (args.format === undefined || ['json', 'fasta'].includes(args.format))
  );
};

const isValidGeneTreeArgs = (
  args: any
): args is { gene_id: string; species?: string; format?: string; clusterset_id?: string } => {
  return (
    typeof args === 'object' &&
    args !== null &&
    typeof args.gene_id === 'string' &&
    args.gene_id.length > 0 &&
    (args.species === undefined || typeof args.species === 'string') &&
    (args.format === undefined || ['json', 'phyloxml'].includes(args.format)) &&
    (args.clusterset_id === undefined || typeof args.clusterset_id === 'string')
  );
};

const isValidMotifArgs = (
  args: any
): args is { region: string; species?: string; binding_matrix?: string } => {
  return (
    typeof args === 'object' &&
    args !== null &&
    typeof args.region === 'string' &&
    args.region.length > 0 &&
    (args.species === undefined || typeof args.species === 'string') &&
    (args.binding_matrix === undefined || typeof args.binding_matrix === 'string')
  );
};

class EnsemblServer {
  private server: Server;
  private readonly send = axios.getAdapter(axios.defaults.adapter);
  private apiClient: AxiosInstance;

  constructor() {
    this.server = new Server(
      {
        name: 'ensembl-server',
        version: '1.0.0',
      },
      {
        capabilities: {
          resources: {},
          tools: {},
        },
      }
    );

    // Initialize Ensembl REST API client
    this.apiClient = axios.create({
      baseURL: 'https://rest.ensembl.org',
      adapter: ensemblAdapter(this.send),
      headers: {
        'User-Agent': 'Ensembl-MCP-Server/1.0.0',
        'Content-Type': 'application/json',
        'Accept': 'application/json',
      },
    });

    this.apiClient.interceptors.response.use(response => {
      const { data, config } = response;
      const path = config.url || '';
      const accept = String(config.headers.Accept || '');
      if (typeof data === 'string') {
        if (accept.includes('xml') && /^\s*<(?!html|!doctype html)/i.test(data)) return response;
        if (path.startsWith('/sequence/') && (accept.includes('fasta') ? data.startsWith('>') :
            accept.includes('plain') && /^[A-Za-z*\s-]+$/.test(data))) return response;
        throw new Error('Unexpected Ensembl text response');
      }
      let valid = !!data && typeof data === 'object';
      if (path === '/lookup/id') {
        const { ids } = typeof config.data === 'string' ? JSON.parse(config.data) : config.data;
        valid = valid && !Array.isArray(data) && ids.every((id: string) =>
          Object.hasOwn(data, id) && (data[id] === null || (typeof data[id] === 'object' &&
            (!data[id].id || data[id].id === id.split('.')[0] || data[id].id === id))));
      } else if (path.startsWith('/lookup/')) {
        valid = !!data?.id && (!path.startsWith('/lookup/id/') ||
          decodeURIComponent(path.split('/').pop()!).split('.')[0].toUpperCase() === String(data.id).split('.')[0].toUpperCase());
      } else if (path.startsWith('/sequence/')) {
        valid = Array.isArray(data)
          ? config.params?.multiple_sequences === 1 && data.length > 0 &&
            data.every(row => typeof row?.seq === 'string' && row.seq.length > 0)
          : typeof data?.seq === 'string' && data.seq.length > 0;
      }
      else if (path.startsWith('/info/assembly/')) valid = !!data?.assembly_name;
      else if (path === '/info/species') valid = Array.isArray(data?.species);
      else if (path.startsWith('/map/')) valid = Array.isArray(data?.mappings);
      else if (path.startsWith('/homology/')) valid = Array.isArray(data?.data);
      else if (path.startsWith('/genetree/')) valid = !!(data?.tree || data?.id || data?.rooted);
      else if (/^\/(vep|xrefs|overlap)\//.test(path)) valid = Array.isArray(data);
      if (!valid) throw new Error('Incomplete Ensembl response');
      return response;
    });

    this.setupResourceHandlers();
    this.setupToolHandlers();

    // Error handling
    this.server.onerror = (error) => console.error('[MCP Error]', error);
    process.on('SIGINT', async () => {
      await this.server.close();
      process.exit(0);
    });
  }

  private setupResourceHandlers() {
    // All resources are addressed through templates.
    this.server.setRequestHandler(ListResourcesRequestSchema, async () => ({ resources: [] }));

    // List available resource templates
    this.server.setRequestHandler(
      ListResourceTemplatesRequestSchema,
      async () => ({
        resourceTemplates: [
          {
            uriTemplate: 'ensembl://gene/{gene_id}',
            name: 'Ensembl gene information',
            mimeType: 'application/json',
            description: 'Complete gene information and annotations from Ensembl',
          },
          {
            uriTemplate: 'ensembl://sequence/{region}',
            name: 'Genomic sequence',
            mimeType: 'text/plain',
            description: 'DNA sequence for genomic coordinates',
          },
          {
            uriTemplate: 'ensembl://homologues/{gene_id}',
            name: 'Gene homologs',
            mimeType: 'application/json',
            description: 'Orthologous and paralogous genes across species',
          },
        ],
      })
    );

    // Handle resource requests
    this.server.setRequestHandler(
      ReadResourceRequestSchema,
      (request, { signal }) => runEnsemblCall(signal, async () => {
        const uri = request.params.uri;

        // Handle gene info requests
        const geneMatch = uri.match(/^ensembl:\/\/gene\/([^/]+)$/);
        if (geneMatch) {
          const geneId = geneMatch[1];
          try {
            const result = await this.handleLookupGene({ gene_id: geneId });
            if ('isError' in result && result.isError) throw new Error(result.content[0].text);
            return {
              contents: [
                {
                  uri: request.params.uri,
                  mimeType: 'application/json',
                  text: result.content[0].text,
                },
              ],
            };
          } catch (error) {
            throw new McpError(
              ErrorCode.InternalError,
              `Failed to fetch gene ${geneId}: ${error instanceof Error ? error.message : 'Unknown error'}`
            );
          }
        }

        // Handle sequence requests
        const sequenceMatch = uri.match(/^ensembl:\/\/sequence\/(.+)$/);
        if (sequenceMatch) {
          const region = decodeURIComponent(sequenceMatch[1]);
          try {
            const result = await this.handleGetSequence({ region });
            if ('isError' in result && result.isError) throw new Error(result.content[0].text);
            return {
              contents: [
                {
                  uri: request.params.uri,
                  mimeType: 'text/plain',
                  text: result.content[0].text,
                },
              ],
            };
          } catch (error) {
            throw new McpError(
              ErrorCode.InternalError,
              `Failed to fetch sequence for ${region}: ${error instanceof Error ? error.message : 'Unknown error'}`
            );
          }
        }

        // Handle homolog requests
        const homologMatch = uri.match(/^ensembl:\/\/homologues\/([^/]+)$/);
        if (homologMatch) {
          const geneId = homologMatch[1];
          try {
            const result = await this.handleGetHomologs({ gene_id: geneId });
            if ('isError' in result && result.isError) throw new Error(result.content[0].text);
            return {
              contents: [
                {
                  uri: request.params.uri,
                  mimeType: 'application/json',
                  text: result.content[0].text,
                },
              ],
            };
          } catch (error) {
            throw new McpError(
              ErrorCode.InternalError,
              `Failed to fetch homologs for ${geneId}: ${error instanceof Error ? error.message : 'Unknown error'}`
            );
          }
        }

        throw new McpError(
          ErrorCode.InvalidRequest,
          `Invalid URI format: ${uri}`
        );
      })
    );
  }

  private setupToolHandlers() {
    const catalog: { tools: Tool[] } = {
      tools: [
        // Gene & Transcript Information
        {
          name: 'lookup_gene',
          description: 'Get detailed gene information by stable ID or symbol',
          inputSchema: {
            type: 'object',
            properties: {
              gene_id: { type: 'string', description: 'Ensembl gene ID or gene symbol (e.g., ENSG00000139618, BRCA2)' },
              species: { type: 'string', description: 'Species name (default: homo_sapiens)' },
              expand: { type: 'boolean', description: 'Include transcript and exon details (default: false)' },
              format: { type: 'string', enum: ['json'], description: 'Gene metadata is available as JSON. Use get_sequence for FASTA.' },
            },
            required: ['gene_id'],
          },
        },
        {
          name: 'get_transcripts',
          description: 'Get all transcripts for a gene with detailed structure',
          inputSchema: {
            type: 'object',
            properties: {
              gene_id: { type: 'string', description: 'Ensembl gene ID' },
              species: { type: 'string', description: 'Species name (default: homo_sapiens)' },
              canonical_only: { type: 'boolean', description: 'Return only canonical transcript (default: false)' },
            },
            required: ['gene_id'],
          },
        },
        {
          name: 'search_genes',
          description: 'Look up a gene by exact symbol or synonym',
          inputSchema: {
            type: 'object',
            properties: {
              query: { type: 'string', description: 'Gene symbol or synonym' },
              species: { type: 'string', description: 'Species name (default: homo_sapiens)' },
              feature: { type: 'string', enum: ['gene', 'transcript'], description: 'Feature type to search (default: gene)' },
              biotype: { type: 'string', description: 'Filter by biotype (e.g., protein_coding, lncRNA)' },
              limit: { type: 'integer', description: 'Maximum results (1-200, default: 25)', minimum: 1, maximum: 200 },
            },
            required: ['query'],
          },
        },
        // Sequence Data
        {
          name: 'get_sequence',
          description: 'Get DNA sequence for genomic coordinates or gene/transcript ID',
          inputSchema: {
            type: 'object',
            properties: {
              region: { type: 'string', description: 'Genomic region (chr:start-end) or feature ID' },
              species: { type: 'string', description: 'Species name (default: homo_sapiens)' },
              format: { type: 'string', enum: ['json', 'fasta'], description: 'Output format (default: fasta)' },
              mask: { type: 'string', enum: ['hard', 'soft'], description: 'Repeat masking type (optional)' },
              multiple_sequences: { type: 'boolean', description: 'Return multiple sequences if applicable (default: false)' },
            },
            required: ['region'],
          },
        },
        {
          name: 'get_cds_sequence',
          description: 'Get coding sequence (CDS) for a transcript',
          inputSchema: {
            type: 'object',
            properties: {
              transcript_id: { type: 'string', description: 'Ensembl transcript ID' },
              species: { type: 'string', description: 'Species name (default: homo_sapiens)' },
              format: { type: 'string', enum: ['json', 'fasta'], description: 'Output format (default: fasta)' },
            },
            required: ['transcript_id'],
          },
        },
        {
          name: 'translate_sequence',
          description: 'Translate DNA sequence to protein sequence',
          inputSchema: {
            type: 'object',
            properties: {
              sequence: { type: 'string', description: 'DNA sequence to translate' },
              genetic_code: { type: 'integer', const: 1, description: 'Only the standard genetic code (1) is supported' },
            },
            required: ['sequence'],
          },
        },
        // Comparative Genomics
        {
          name: 'get_homologs',
          description: 'Find orthologous and paralogous genes across species',
          inputSchema: {
            type: 'object',
            properties: {
              gene_id: { type: 'string', description: 'Ensembl gene ID' },
              species: { type: 'string', description: 'Source species name (default: homo_sapiens)' },
              target_species: { type: 'string', description: 'Target species to search (optional)' },
              type: { type: 'string', enum: ['orthologues', 'paralogues', 'all'], description: 'Homolog type (default: all)' },
              format: { type: 'string', enum: ['json', 'xml'], description: 'Output format (default: json)' },
            },
            required: ['gene_id'],
          },
        },
        {
          name: 'get_gene_tree',
          description: 'Get phylogenetic tree for gene family',
          inputSchema: {
            type: 'object',
            properties: {
              gene_id: { type: 'string', description: 'Ensembl gene ID' },
              species: { type: 'string', description: 'Species name (default: homo_sapiens)' },
              format: { type: 'string', enum: ['json', 'phyloxml'], description: 'Tree format (default: json)' },
              clusterset_id: { type: 'string', description: 'Specific clusterset ID (optional)' },
            },
            required: ['gene_id'],
          },
        },
        // Variant Data
        {
          name: 'get_variants',
          description: 'Get genetic variants in a genomic region',
          inputSchema: {
            type: 'object',
            properties: {
              region: { type: 'string', description: 'Genomic region (chr:start-end)' },
              species: { type: 'string', description: 'Species name (default: homo_sapiens)' },
              format: { type: 'string', enum: ['json'], description: 'Output format (default: json)' },
              consequence_type: { type: 'array', items: { type: 'string' }, description: 'Filter by consequence types' },
            },
            required: ['region'],
          },
        },
        {
          name: 'get_variant_consequences',
          description: 'Predict consequences of variants on genes and transcripts',
          inputSchema: {
            type: 'object',
            properties: {
              variants: { type: 'array', minItems: 1, items: { type: 'string', minLength: 1 }, description: 'Variant IDs or HGVS notation' },
              species: { type: 'string', description: 'Species name (default: homo_sapiens)' },
            },
            required: ['variants'],
          },
        },
        // Regulatory Features
        {
          name: 'get_regulatory_features',
          description: 'Get regulatory elements (enhancers, promoters, TFBS) in genomic region',
          inputSchema: {
            type: 'object',
            properties: {
              region: { type: 'string', description: 'Genomic region (chr:start-end)' },
              species: { type: 'string', description: 'Species name (default: homo_sapiens)' },
            },
            required: ['region'],
          },
        },
        {
          name: 'get_motif_features',
          description: 'Get transcription factor binding motifs in genomic region',
          inputSchema: {
            type: 'object',
            properties: {
              region: { type: 'string', description: 'Genomic region (chr:start-end)' },
              species: { type: 'string', description: 'Species name (default: homo_sapiens)' },
            },
            required: ['region'],
          },
        },
        // Cross-References & Annotations
        {
          name: 'get_xrefs',
          description: 'Get external database cross-references for genes',
          inputSchema: {
            type: 'object',
            properties: {
              gene_id: { type: 'string', description: 'Ensembl gene ID' },
              species: { type: 'string', description: 'Species name (default: homo_sapiens)' },
              external_db: { type: 'string', description: 'Specific external database (optional)' },
              all_levels: { type: 'boolean', description: 'Include transcript and translation xrefs (default: false)' },
            },
            required: ['gene_id'],
          },
        },
        {
          name: 'map_coordinates',
          description: 'Convert coordinates between genome assemblies',
          inputSchema: {
            type: 'object',
            properties: {
              region: { type: 'string', description: 'Genomic region (chr:start-end)' },
              species: { type: 'string', description: 'Species name (default: homo_sapiens)' },
              source_assembly: { type: 'string', minLength: 1, description: 'Source assembly name' },
              target_assembly: { type: 'string', description: 'Target assembly name' },
            },
            required: ['region', 'source_assembly', 'target_assembly'],
          },
        },
        // Species & Assembly Information
        {
          name: 'list_species',
          description: 'Get list of available species and assemblies',
          inputSchema: {
            type: 'object',
            properties: {
              division: { type: 'string', description: 'Ensembl division (e.g., vertebrates, plants, fungi)' },
            },
            required: [],
          },
        },
        {
          name: 'get_assembly_info',
          description: 'Get genome assembly information and statistics',
          inputSchema: {
            type: 'object',
            properties: {
              species: { type: 'string', description: 'Species name (default: homo_sapiens)' },
              bands: { type: 'boolean', description: 'Include chromosome banding patterns (default: false)' },
            },
            required: [],
          },
        },
        {
          name: 'get_karyotype',
          description: 'Get chromosome information and karyotype',
          inputSchema: {
            type: 'object',
            properties: {
              species: { type: 'string', description: 'Species name (default: homo_sapiens)' },
            },
            required: [],
          },
        },
        // Batch Processing
        {
          name: 'batch_gene_lookup',
          description: 'Look up multiple genes simultaneously',
          inputSchema: {
            type: 'object',
            properties: {
              gene_ids: { type: 'array', items: { type: 'string' }, description: 'List of gene IDs (max 200)', minItems: 1, maxItems: 200 },
              species: { type: 'string', description: 'Species name (default: homo_sapiens)' },
              format: { type: 'string', enum: ['json', 'xml'], description: 'Output format (default: json)' },
            },
            required: ['gene_ids'],
          },
        },
        {
          name: 'batch_sequence_fetch',
          description: 'Fetch sequences for multiple regions or features',
          inputSchema: {
            type: 'object',
            properties: {
              regions: { type: 'array', items: { type: 'string' }, description: 'List of regions or feature IDs (max 50)', minItems: 1, maxItems: 50 },
              species: { type: 'string', description: 'Species name (default: homo_sapiens)' },
              format: { type: 'string', enum: ['json', 'fasta'], description: 'Output format (default: fasta)' },
            },
            required: ['regions'],
          },
        },
      ],
    };
    this.server.setRequestHandler(ListToolsRequestSchema, async () => catalog);
    const ajv = new AjvJsonSchemaValidator();
    const validators = new Map(catalog.tools.map(tool => [
      tool.name, ajv.getValidator({ ...tool.inputSchema, additionalProperties: false }),
    ]));

    this.server.setRequestHandler(CallToolRequestSchema, (request, { signal }) => runEnsemblCall(signal, async () => {
      const { name, arguments: args } = request.params;

      const check = validators.get(name)?.(args ?? {});
      if (check && !check.valid) throw new McpError(ErrorCode.InvalidParams, check.errorMessage);
      switch (name) {
        // Gene & Transcript Information
        case 'lookup_gene':
          return this.handleLookupGene(args);
        case 'get_transcripts':
          return this.handleGetTranscripts(args);
        case 'search_genes':
          return this.handleSearchGenes(args);
        // Sequence Data
        case 'get_sequence':
          return this.handleGetSequence(args);
        case 'get_cds_sequence':
          return this.handleGetCdsSequence(args);
        case 'translate_sequence':
          return this.handleTranslateSequence(args);
        // Comparative Genomics
        case 'get_homologs':
          return this.handleGetHomologs(args);
        case 'get_gene_tree':
          return this.handleGetGeneTree(args);
        // Variant Data
        case 'get_variants':
          return this.handleGetVariants(args);
        case 'get_variant_consequences':
          return this.handleGetVariantConsequences(args);
        // Regulatory Features
        case 'get_regulatory_features':
          return this.handleGetRegulatoryFeatures(args);
        case 'get_motif_features':
          return this.handleGetMotifFeatures(args);
        // Cross-References & Annotations
        case 'get_xrefs':
          return this.handleGetXrefs(args);
        case 'map_coordinates':
          return this.handleMapCoordinates(args);
        // Species & Assembly Information
        case 'list_species':
          return this.handleListSpecies(args);
        case 'get_assembly_info':
          return this.handleGetAssemblyInfo(args);
        case 'get_karyotype':
          return this.handleGetKaryotype(args);
        // Batch Processing
        case 'batch_gene_lookup':
          return this.handleBatchGeneLookup(args);
        case 'batch_sequence_fetch':
          return this.handleBatchSequenceFetch(args);
        default:
          throw new McpError(
            ErrorCode.MethodNotFound,
            `Unknown tool: ${name}`
          );
      }
    }));
  }

  // Utility methods
  private getDefaultSpecies(species?: string): string {
    return species || 'homo_sapiens';
  }

  private formatGenomicRegion(region: string): string {
    // Handle different region formats and ensure proper formatting
    // Support formats like: chr1:1000-2000, 1:1000-2000, ENSG00000139618
    if (region.includes(':') && region.includes('-')) {
      // Already in proper format
      return region;
    } else if (region.startsWith('ENS')) {
      // Gene/transcript/exon ID
      return region;
    } else {
      // Assume it's a chromosome name, return as-is
      return region;
    }
  }

  private handleError(error: any, context: string) {
    const message = error.response?.data?.error || error.message || 'Unknown error';
    return {
      content: [
        {
          type: 'text',
          text: `Error ${context}: ${message}`,
        },
      ],
      isError: true,
    };
  }

  // Tool handler implementations
  private async handleLookupGene(args: any) {
    if (!isValidGeneArgs(args)) {
      throw new McpError(ErrorCode.InvalidParams, 'Invalid gene lookup arguments');
    }

    try {
      const species = this.getDefaultSpecies(args.species);

      const id = encodeURIComponent(args.gene_id);
      const endpoint = /^(?:ENS[A-Z]*\d+(?:\.\d+)?|MGP_[\w]+_G\d+|WBGene\d+)$/i.test(args.gene_id)
        ? '/lookup/id/' + id
        : '/lookup/symbol/' + encodeURIComponent(species) + '/' + id;
      const params: any = { species };

      if (args.expand) {
        params.expand = 1;
      }

      const response = await this.apiClient.get(endpoint, { params });

      return {
        content: [
          {
            type: 'text',
            text: typeof response.data === 'object'
              ? JSON.stringify(response.data, null, 2)
              : String(response.data),
          },
        ],
      };
    } catch (error) {
      return this.handleError(error, 'looking up gene');
    }
  }

  private async handleGetTranscripts(args: any) {
    if (!isValidTranscriptArgs(args)) {
      throw new McpError(ErrorCode.InvalidParams, 'Invalid transcript arguments');
    }

    try {
      const species = this.getDefaultSpecies(args.species);
      const id = args.gene_id;
      const response = await this.apiClient.get('/lookup/id/' + encodeURIComponent(id), {
        params: { species, expand: 1 },
        adapter: ensemblAdapter(this.send, id),
      });

      const gene = response.config.url === '/lookup/id' ? response.data[id] : response.data;
      if (!gene?.id || !Array.isArray(gene.Transcript)) throw new Error('Missing expanded transcript list');
      let transcripts = gene.Transcript;

      if (args.canonical_only) {
        transcripts = transcripts.filter((t: any) => t.is_canonical === 1);
      }

      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify({
              gene_id: gene.id,
              gene_name: gene.display_name,
              transcript_count: transcripts.length,
              transcripts: transcripts,
            }, null, 2),
          },
        ],
      };
    } catch (error) {
      return this.handleError(error, 'fetching transcripts');
    }
  }

  private async handleSearchGenes(args: any) {
    if (!isValidSearchArgs(args)) {
      throw new McpError(ErrorCode.InvalidParams, 'Invalid search arguments');
    }

    try {
      const species = this.getDefaultSpecies(args.species);
      const feature = args.feature || 'gene';
      const limit = args.limit || 25;

      const response = await this.apiClient.get(
        '/xrefs/symbol/' + encodeURIComponent(species) + '/' + encodeURIComponent(args.query),
        { params: { object_type: feature } },
      );
      if (!Array.isArray(response.data)) throw new Error('Invalid Ensembl symbol response');
      const results = [];
      if (args.biotype) {
        for (let i = 0; i < response.data.length && results.length < limit; i += 100) {
          const batch = response.data.slice(i, i + 100);
          const details = await this.apiClient.post('/lookup/id', { ids: batch.map(row => row.id) });
          for (const row of batch) {
            if (details.data[row.id]?.biotype === args.biotype) results.push(row);
            if (results.length === limit) break;
          }
        }
      } else {
        results.push(...response.data.slice(0, limit));
      }
      return { content: [{ type: 'text', text: JSON.stringify(results, null, 2) }] };
    } catch (error) {
      return this.handleError(error, 'searching genes');
    }
  }

  private sequenceHeaders(format: string) {
    const accept = format === 'json' ? 'application/json' : 'text/x-fasta';
    return { Accept: accept, 'Content-Type': accept };
  }

  private async handleGetSequence(args: any) {
    if (!isValidSequenceArgs(args)) {
      throw new McpError(ErrorCode.InvalidParams, 'Invalid sequence arguments');
    }

    try {
      const species = this.getDefaultSpecies(args.species);
      const format = args.format || 'fasta';
      const region = this.formatGenomicRegion(args.region);

      let endpoint: string;
      const params: any = {};

      if (region.startsWith('ENS')) {
        // Feature ID
        endpoint = `/sequence/id/${region}`;
        params.type = 'genomic';
      } else {
        // Genomic region
        endpoint = `/sequence/region/${species}/${region}`;
      }

      if (args.mask) {
        params.mask = args.mask;
      }

      if (args.multiple_sequences) {
        params.multiple_sequences = 1;
      }

      const response = await this.apiClient.get(endpoint, { params, headers: this.sequenceHeaders(format) });

      return {
        content: [
          {
            type: 'text',
            text: format === 'json'
              ? JSON.stringify(response.data, null, 2)
              : typeof response.data === 'string'
                ? response.data
                : JSON.stringify(response.data, null, 2),
          },
        ],
      };
    } catch (error) {
      return this.handleError(error, 'fetching sequence');
    }
  }

  private async handleGetCdsSequence(args: any) {
    if (!isValidCdsArgs(args)) {
      throw new McpError(ErrorCode.InvalidParams, 'Invalid CDS sequence arguments');
    }

    try {
      const species = this.getDefaultSpecies(args.species);
      const format = args.format || 'fasta';

      const response = await this.apiClient.get(`/sequence/id/${args.transcript_id}`, {
        params: {
          type: 'cds',
          species,
        },
        headers: this.sequenceHeaders(format),
      });

      return {
        content: [
          {
            type: 'text',
            text: format === 'json'
              ? JSON.stringify(response.data, null, 2)
              : typeof response.data === 'string'
                ? response.data
                : JSON.stringify(response.data, null, 2),
          },
        ],
      };
    } catch (error) {
      return this.handleError(error, 'fetching CDS sequence');
    }
  }

  private async handleTranslateSequence(args: any) {
    try {
      const geneticCode = args.genetic_code || 1;

      // Simple translation implementation
      const codonTable: { [key: string]: string } = {
        'TTT': 'F', 'TTC': 'F', 'TTA': 'L', 'TTG': 'L',
        'TCT': 'S', 'TCC': 'S', 'TCA': 'S', 'TCG': 'S',
        'TAT': 'Y', 'TAC': 'Y', 'TAA': '*', 'TAG': '*',
        'TGT': 'C', 'TGC': 'C', 'TGA': '*', 'TGG': 'W',
        'CTT': 'L', 'CTC': 'L', 'CTA': 'L', 'CTG': 'L',
        'CCT': 'P', 'CCC': 'P', 'CCA': 'P', 'CCG': 'P',
        'CAT': 'H', 'CAC': 'H', 'CAA': 'Q', 'CAG': 'Q',
        'CGT': 'R', 'CGC': 'R', 'CGA': 'R', 'CGG': 'R',
        'ATT': 'I', 'ATC': 'I', 'ATA': 'I', 'ATG': 'M',
        'ACT': 'T', 'ACC': 'T', 'ACA': 'T', 'ACG': 'T',
        'AAT': 'N', 'AAC': 'N', 'AAA': 'K', 'AAG': 'K',
        'AGT': 'S', 'AGC': 'S', 'AGA': 'R', 'AGG': 'R',
        'GTT': 'V', 'GTC': 'V', 'GTA': 'V', 'GTG': 'V',
        'GCT': 'A', 'GCC': 'A', 'GCA': 'A', 'GCG': 'A',
        'GAT': 'D', 'GAC': 'D', 'GAA': 'E', 'GAG': 'E',
        'GGT': 'G', 'GGC': 'G', 'GGA': 'G', 'GGG': 'G',
      };

      const sequence = args.sequence.toUpperCase().replace(/\s/g, '');
      if (!/^[ATCG]+$/.test(sequence)) {
        throw new Error('Expected unambiguous DNA. No characters were discarded.');
      }
      let protein = '';

      for (let i = 0; i < sequence.length - 2; i += 3) {
        const codon = sequence.substr(i, 3);
        if (codon.length === 3) {
          protein += codonTable[codon] || 'X';
        }
      }

      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify({
              input_sequence: args.sequence,
              cleaned_sequence: sequence,
              protein_sequence: protein,
              genetic_code: geneticCode,
              length: protein.length,
            }, null, 2),
          },
        ],
      };
    } catch (error) {
      return this.handleError(error, 'translating sequence');
    }
  }

  private async handleGetHomologs(args: any) {
    if (!isValidHomologArgs(args)) {
      throw new McpError(ErrorCode.InvalidParams, 'Invalid homolog arguments');
    }

    try {
      const species = this.getDefaultSpecies(args.species);

      const accept = args.format === 'xml' ? 'text/xml' : 'application/json';
      const response = await this.apiClient.get('/homology/id/' + encodeURIComponent(species) +
        '/' + encodeURIComponent(args.gene_id), {
        params: { target_species: args.target_species, type: args.type, sequence: 'none' },
        headers: { Accept: accept, 'Content-Type': accept },
      });
      const text = typeof response.data === 'string' ? response.data : JSON.stringify(response.data, null, 2);
      return { content: [{ type: 'text', text }] };
    } catch (error) {
      return this.handleError(error, 'fetching comparative gene data');
    }
  }

  private async handleGetGeneTree(args: any) {
    if (!isValidGeneTreeArgs(args)) {
      throw new McpError(ErrorCode.InvalidParams, 'Invalid gene tree arguments');
    }

    try {
      const format = args.format || 'json';

      const species = this.getDefaultSpecies(args.species);
      const endpoint = '/genetree/member/id/' + encodeURIComponent(species) + '/' + encodeURIComponent(args.gene_id);
      const accept = format === 'phyloxml' ? 'text/x-phyloxml+xml' : 'application/json';
      const response = await this.apiClient.get(endpoint, {
        params: { clusterset_id: args.clusterset_id },
        headers: { Accept: accept, 'Content-Type': accept },
      });

      return {
        content: [
          {
            type: 'text',
            text: typeof response.data === 'object'
              ? JSON.stringify(response.data, null, 2)
              : String(response.data),
          },
        ],
      };
    } catch (error) {
      return this.handleError(error, 'fetching gene tree');
    }
  }

  private async handleGetVariants(args: any) {
    if (!isValidVariantArgs(args)) {
      throw new McpError(ErrorCode.InvalidParams, 'Invalid variant arguments');
    }

    try {
      const species = this.getDefaultSpecies(args.species);
      const region = this.formatGenomicRegion(args.region);
      const response = await this.apiClient.get('/overlap/region/' + species + '/' + region, {
        params: { feature: 'variation' },
      });
      if (!Array.isArray(response.data)) throw new Error('Invalid Ensembl overlap response');
      const rows = args.consequence_type?.length
        ? response.data.filter(row => args.consequence_type?.includes(row.consequence_type))
        : response.data;
      return { content: [{ type: 'text', text: JSON.stringify(rows, null, 2) }] };
    } catch (error) {
      return this.handleError(error, 'fetching variants');
    }
  }

  private async handleGetVariantConsequences(args: any) {
    try {
      const species = this.getDefaultSpecies(args.species);
      const hgvs = args.variants.every((id: string) => id.includes(':'));
      if (!hgvs && args.variants.some((id: string) => id.includes(':'))) {
        throw new Error('Submit identifiers and HGVS notations separately');
      }
      const response = await this.apiClient.post('/vep/' + encodeURIComponent(species) + (hgvs ? '/hgvs' : '/id'),
        hgvs ? { hgvs_notations: args.variants } : { ids: args.variants });

      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(response.data, null, 2),
          },
        ],
      };
    } catch (error) {
      return this.handleError(error, 'predicting variant consequences');
    }
  }

  private async overlap(args: { species?: string; region: string }, feature: string) {
    try {
      const species = this.getDefaultSpecies(args.species);
      const region = this.formatGenomicRegion(args.region);
      const response = await this.apiClient.get('/overlap/region/' + species + '/' + region, {
        params: { feature },
      });
      if (!Array.isArray(response.data)) throw new Error('Invalid Ensembl overlap response');
      return { content: [{ type: 'text', text: JSON.stringify(response.data, null, 2) }] };
    } catch (error) {
      return this.handleError(error, 'fetching ' + feature + ' features');
    }
  }

  private async handleGetRegulatoryFeatures(args: any) {
    if (!isValidRegulatoryArgs(args)) throw new McpError(ErrorCode.InvalidParams, 'Invalid regulatory arguments');
    return this.overlap(args, 'regulatory');
  }

  private async handleGetMotifFeatures(args: any) {
    if (!isValidMotifArgs(args)) throw new McpError(ErrorCode.InvalidParams, 'Invalid motif arguments');
    return this.overlap(args, 'motif');
  }

  private async handleGetXrefs(args: any) {
    if (!isValidXrefArgs(args)) {
      throw new McpError(ErrorCode.InvalidParams, 'Invalid xref arguments');
    }

    try {
      const species = this.getDefaultSpecies(args.species);

      const params: any = { species };

      if (args.external_db) {
        params.external_db = args.external_db;
      }

      if (args.all_levels) {
        params.all_levels = 1;
      }

      const response = await this.apiClient.get(`/xrefs/id/${args.gene_id}`, { params });

      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(response.data, null, 2),
          },
        ],
      };
    } catch (error) {
      return this.handleError(error, 'fetching cross-references');
    }
  }

  private async handleMapCoordinates(args: any) {
    try {
      const species = this.getDefaultSpecies(args.species);
      const region = this.formatGenomicRegion(args.region);

      const response = await this.apiClient.get('/map/' + species + '/' +
        encodeURIComponent(args.source_assembly) + '/' + region + '/' + encodeURIComponent(args.target_assembly));

      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(response.data, null, 2),
          },
        ],
      };
    } catch (error) {
      return this.handleError(error, 'mapping coordinates');
    }
  }

  private async handleListSpecies(args: any) {
    try {
      const params: any = {};

      if (args.division) {
        params.division = args.division;
      }

      const response = await this.apiClient.get('/info/species', { params });

      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(response.data, null, 2),
          },
        ],
      };
    } catch (error) {
      return this.handleError(error, 'listing species');
    }
  }

  private async handleGetAssemblyInfo(args: any) {
    if (!isValidAssemblyArgs(args)) {
      throw new McpError(ErrorCode.InvalidParams, 'Invalid assembly info arguments');
    }

    try {
      const species = this.getDefaultSpecies(args.species);

      const params: any = {};

      if (args.bands) {
        params.bands = 1;
      }

      const response = await this.apiClient.get(`/info/assembly/${species}`, { params });

      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(response.data, null, 2),
          },
        ],
      };
    } catch (error) {
      return this.handleError(error, 'fetching assembly info');
    }
  }

  private async handleGetKaryotype(args: any) {
    if (!isValidAssemblyArgs(args)) {
      throw new McpError(ErrorCode.InvalidParams, 'Invalid karyotype arguments');
    }

    try {
      const species = this.getDefaultSpecies(args.species);

      const response = await this.apiClient.get(`/info/assembly/${species}`, {
        params: { bands: 1 },
      });

      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify({
              species,
              assembly_name: response.data.assembly_name,
              karyotype: response.data.karyotype || [],
              chromosomes: response.data.top_level_region || [],
            }, null, 2),
          },
        ],
      };
    } catch (error) {
      return this.handleError(error, 'fetching karyotype');
    }
  }

  private async handleBatchGeneLookup(args: any) {
    if (!isValidBatchArgs(args)) {
      throw new McpError(ErrorCode.InvalidParams, 'Invalid batch gene lookup arguments');
    }

    try {
      const species = this.getDefaultSpecies(args.species);
      const accept = args.format === 'xml' ? 'text/xml' : 'application/json';
      const response = await this.apiClient.post('/lookup/id', { ids: args.gene_ids }, {
        params: { species },
        headers: { Accept: accept },
      });
      const text = typeof response.data === 'string' ? response.data : JSON.stringify(response.data, null, 2);
      return { content: [{ type: 'text', text }] };
    } catch (error) {
      return this.handleError(error, 'batch gene lookup');
    }
  }

  private async handleBatchSequenceFetch(args: any) {
    try {
      const species = this.getDefaultSpecies(args.species);
      const format = args.format || 'fasta';

      const results = [];

      for (const region of args.regions) {
        try {
          const sequenceResult = await this.handleGetSequence({
            region,
            species,
            format,
          });
          const text = sequenceResult.content[0].text;
          if ('isError' in sequenceResult && sequenceResult.isError) throw new Error(text);
          results.push({
            region,
            success: true,
            data: format === 'json' ? JSON.parse(text) : text,
          });
        } catch (error) {
          results.push({
            region,
            success: false,
            error: error instanceof Error ? error.message : 'Unknown error',
          });
        }
      }

      return {
        isError: results.every(item => !item.success),
        content: [
          {
            type: 'text',
            text: JSON.stringify({ batch_results: results }, null, 2),
          },
        ],
      };
    } catch (error) {
      return this.handleError(error, 'batch sequence fetch');
    }
  }

  async run() {
    const transport = new StdioServerTransport();
    await this.server.connect(transport);
    console.error('Ensembl MCP server running on stdio');
  }
}

const server = new EnsemblServer();
server.run().catch(console.error);
