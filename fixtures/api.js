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
