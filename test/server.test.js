import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const client = new Client({ name: 'test', version: '1' });
before(async () => {
  await client.connect(new StdioClientTransport({
    command: process.execPath,
    args: ['--import', './fixtures/api.js', 'build/index.js'],
  }));
  const { tools } = await client.listTools();
  assert.ok(tools.some(tool => tool.name === 'lookup_gene'));
});
after(() => client.close());

async function call(method, args) {
  const result = await client.callTool({ name: method, arguments: args });
  const text = result.content[0].text;
  if (result.isError) throw new Error(text);
  return JSON.parse(text);
}

test('uses symbol and identifier endpoints and enforces limits', async () => {
  for (const format of ['gff', 'fasta']) {
    await assert.rejects(call('lookup_gene', { gene_id: 'example', format }), /format/);
  }
  const symbol = await call('lookup_gene', { gene_id: 'example', format: 'json' });
  assert.equal(symbol.url, '/lookup/symbol/homo_sapiens/example');
  const id = await call('lookup_gene', { gene_id: 'ENSG123' });
  assert.equal(id.url, '/lookup/id/ENSG123');
  assert.deepEqual(await call('search_genes', { query: 'example', limit: 1 }), [{ id: 'one' }]);
  await assert.rejects(call('search_genes', { query: 'example', limit: 0 }), /limit/);
});

test('advertises readable resources and propagates failed reads', async () => {
  assert.deepEqual((await client.listResources()).resources, []);
  assert.equal((await client.listResourceTemplates()).resourceTemplates.length, 3);
  await assert.rejects(client.readResource({ uri: 'ensembl://gene/missing' }), /missing record/);
});

test('applies the result limit after filtering by biotype', async () => {
  const rows = await call('search_genes', { query: 'example', limit: 1, biotype: 'b' });
  assert.deepEqual(rows, [{ id: 'two' }]);
});

test('preserves service failures for individual and batch requests', async () => {
  await assert.rejects(call('get_homologs', { gene_id: 'outage' }), /upstream unavailable/);
  await assert.rejects(call('get_regulatory_features', { region: 'outage' }), /upstream unavailable/);
  await assert.rejects(call('batch_sequence_fetch', { regions: ['outage'] }), /upstream unavailable/);
});

test('routes non-ENS identifiers and assembly names correctly', async () => {
  for (const id of ['MGP_C57BL6NJ_G123', 'WBGene123']) {
    assert.equal((await call('lookup_gene', { gene_id: id })).url, '/lookup/id/' + id);
  }
  const mapped = await call('map_coordinates', { source_assembly: 'first', target_assembly: 'second', region: '1:1-2' });
  assert.equal(mapped.url, '/map/homo_sapiens/first/1:1-2/second');
  assert.match((await call('get_gene_tree', { gene_id: 'example' })).url, /genetree\/member\/id/);
  assert.deepEqual(await call('get_motif_features', { region: '1:1-2' }), [{ feature: 'motif' }]);
});

test('routes identifiers and HGVS notation in separate JSON requests', async () => {
  assert.deepEqual(await call('get_variant_consequences', { variants: ['rs1'] }), [{ ids: ['rs1'] }]);
  assert.deepEqual(await call('get_variant_consequences', { variants: ['id:x'] }), [{ hgvs_notations: ['id:x'] }]);
  await assert.rejects(call('get_variant_consequences', { variants: ['rs1', 'id:x'] }), /separately/);
});

test('rejects unsupported translation inputs instead of silently altering them', async () => {
  await assert.rejects(call('translate_sequence', { sequence: 'N' }), /unambiguous/);
  await assert.rejects(call('translate_sequence', { sequence: 'N', genetic_code: 2 }), /genetic_code/);
});

test('negotiates batch response formats without a format query parameter', async () => {
  const args = { gene_ids: ['one', 'two'] };
  assert.equal((await call('batch_gene_lookup', args)).one.biotype, 'a');
  const xml = await client.callTool({ name: 'batch_gene_lookup', arguments: { ...args, format: 'xml' } });
  assert.equal(xml.content[0].text, '<opt/>');
});

test('returns FASTA by default and JSON when requested', async () => {
  const args = { regions: ['1:1-2'] };
  assert.match((await call('batch_sequence_fetch', args)).batch_results[0].data, /^>example/);
  assert.equal((await call('batch_sequence_fetch', { ...args, format: 'json' })).batch_results[0].data.seq, 'NN');
  const cds = await client.callTool({ name: 'get_cds_sequence', arguments: { transcript_id: 'example' } });
  assert.match(cds.content[0].text, /^>example/);
});

test('accepts multiple JSON sequences when requested', async () => {
  const rows = await call('get_sequence', {
    region: '11:5226900-5226905', format: 'json', multiple_sequences: true,
  });
  assert.deepEqual(rows, [{ seq: 'NN' }, { seq: 'N' }]);
});

test('transcripts recover from a 500 and preserve species and canonical filtering', async () => {
  const result = await call('get_transcripts', {
    gene_id: 'transcript-test', species: 'mus_musculus', canonical_only: true,
  });
  assert.deepEqual(result, {
    gene_id: 'transcript-test', gene_name: 'Test gene',
    transcript_count: 1, transcripts: [{ id: 'second', is_canonical: 1 }],
  });
});
