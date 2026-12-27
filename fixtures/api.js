import axios from 'axios';

axios.defaults.adapter = async config => {
  const { url, params } = config;
  if (url.includes('missing')) throw new Error('missing record');
  if (url === '/xrefs/symbol/homo_sapiens/example' && params.object_type === 'gene') {
    return { config, data: [{ id: 'one' }, { id: 'two' }] };
  }
  if (url.startsWith('/sequence/') && !url.includes('outage')) {
    if (params.multiple_sequences) return { config, data: [{ seq: 'NN' }, { seq: 'N' }] };
    return { config, data: config.headers.Accept === 'text/x-fasta' ? '>example\nNN\n' : { seq: 'NN' } };
  }
  if (url === '/lookup/id/transcript-test') {
    throw new axios.AxiosError('unavailable', undefined, config, undefined, {
      status: 500, headers: {}, data: '<html>Service error</html>',
    });
  }
  if (url === '/lookup/id' && params?.expand === 1) {
    const { ids } = JSON.parse(config.data);
    if (config.method !== 'post' || ids.length !== 1 || ids[0] !== 'transcript-test' ||
        params.species !== 'mus_musculus' || config.headers['Content-Type'] !== 'application/json') {
      throw new Error('Incorrect expanded batch query');
    }
    const gene = {
      id: ids[0], display_name: 'Test gene',
      Transcript: [{ id: 'first', is_canonical: 0 }, { id: 'second', is_canonical: 1 }],
    };
    return { config, data: JSON.stringify({ [gene.id]: gene }) };
  }
  if (url === '/lookup/id') {
    if (params?.format) throw new Error('Unexpected lookup format parameter');
    if (config.headers.Accept === 'text/xml') return { config, data: '<opt/>' };
    const ids = JSON.parse(config.data).ids;
    return { config, data: Object.fromEntries(ids.map(id => [id, { biotype: id === 'one' ? 'a' : 'b' }])) };
  }
  if (url.includes('outage')) throw new Error('upstream unavailable');
  if (url.startsWith('/lookup/id/') || url.startsWith('/lookup/symbol/') ||
      url === '/genetree/member/id/homo_sapiens/example' || url === '/map/homo_sapiens/first/1:1-2/second') {
    return { config, data: { url, id: url.split('/').pop(), mappings: [], tree: {} } };
  }
  if (url === '/overlap/region/homo_sapiens/1:1-2') return { config, data: [{ feature: params.feature }] };
  if (url === '/vep/homo_sapiens/id' || url === '/vep/homo_sapiens/hgvs') {
    return { config, data: [JSON.parse(config.data)] };
  }
  throw new Error('Unexpected route: ' + url);
};
