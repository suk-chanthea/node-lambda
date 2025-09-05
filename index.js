const AWS = require('aws-sdk');
const s3 = new AWS.S3();
const { v4: uuidv4 } = require('uuid');

// Bucket name from environment variable
const BUCKET_NAME = process.env.S3_BUCKET_NAME || 'mongkol';

exports.handler = async (event) => {
  console.log("Event:", JSON.stringify(event, null, 2));

  const httpMethod = event.httpMethod || (event.requestContext?.http?.method) || '';
  const path = event.path || event.rawPath || '';
  const pathParts = path.split('/').filter(Boolean);

  // Expected path structure:
  // /{filename}/messages        → for GET/POST
  // /{filename}/messages/{id}   → for PUT/DELETE

  if (pathParts.length < 2) {
    return formatResponse(400, { error: "Invalid path. Use /{filename}/messages" });
  }

  const filename = pathParts[0]; // e.g. "mydata"
  const s3Key = `data/${filename}.json`; // e.g. "mydata.json"

  try {
    if (httpMethod === 'GET' && pathParts[1] === 'messages') {
      // GET /{filename}/messages → List all
      const data = await getS3JsonFile(s3Key);
      return formatResponse(200, data);

    } else if (httpMethod === 'POST' && pathParts[1] === 'messages') {
      // POST /{filename}/messages → Create
      if (!event.body) {
        return formatResponse(400, { error: 'Request body is required' });
      }

      const body = JSON.parse(event.body);
      const requiredFields = ['sender', 'receiver', 'message'];
      for (let field of requiredFields) {
        if (!body[field]) {
          return formatResponse(400, { error: `Missing required field: ${field}` });
        }
      }

      const newItem = {
        id: uuidv4(),
        sender: body.sender,
        receiver: body.receiver,
        message: body.message,
        date: new Date().toISOString()
      };

      const data = await getS3JsonFile(s3Key);
      data.push(newItem);
      await putS3JsonFile(s3Key, data);

      return formatResponse(201, newItem);

    } else if (httpMethod === 'PUT' && pathParts[1] === 'messages' && pathParts[2]) {
      // PUT /{filename}/messages/{id}
      const id = pathParts[2];
      if (!event.body) {
        return formatResponse(400, { error: 'Request body is required' });
      }

      const body = JSON.parse(event.body);
      const requiredFields = ['sender', 'receiver', 'message'];
      for (let field of requiredFields) {
        if (!body[field]) {
          return formatResponse(400, { error: `Missing required field: ${field}` });
        }
      }

      const data = await getS3JsonFile(s3Key);
      const index = data.findIndex(item => item.id === id);

      if (index === -1) {
        return formatResponse(404, { error: 'Message not found' });
      }

      data[index] = {
        ...data[index],
        sender: body.sender,
        receiver: body.receiver,
        message: body.message,
        // date: new Date().toISOString(), // optional
      };

      await putS3JsonFile(s3Key, data);
      return formatResponse(200, data[index]);

    } else if (httpMethod === 'DELETE' && pathParts[1] === 'messages' && pathParts[2]) {
      // DELETE /{filename}/messages/{id}
      const id = pathParts[2];

      const data = await getS3JsonFile(s3Key);
      const initialLength = data.length;
      const filteredData = data.filter(item => item.id !== id);

      if (filteredData.length === initialLength) {
        return formatResponse(404, { error: 'Message not found' });
      }

      await putS3JsonFile(s3Key, filteredData);
      return formatResponse(200, { message: 'Message deleted', id });

    } else {
      return formatResponse(404, { error: 'Endpoint not found. Use /{filename}/messages' });
    }
  } catch (error) {
    console.error('Error:', error);
    return formatResponse(500, { error: 'Internal Server Error', details: error.message });
  }
};

// ===== S3 Helpers =====

async function getS3JsonFile(s3Key) {
  try {
    const params = {
      Bucket: BUCKET_NAME,
      Key: s3Key
    };

    const result = await s3.getObject(params).promise();
    const content = result.Body.toString('utf-8');
    return content ? JSON.parse(content) : [];
  } catch (error) {
    if (error.code === 'NoSuchKey') {
      // File does not exist yet → return empty array
      return [];
    }
    throw error;
  }
}

async function putS3JsonFile(s3Key, data) {
  const params = {
    Bucket: BUCKET_NAME,
    Key: s3Key,
    Body: JSON.stringify(data, null, 2),
    ContentType: 'application/json'
  };
  await s3.putObject(params).promise();
}

// ===== Response Formatter =====

function formatResponse(statusCode, body) {
  return {
    statusCode,
    headers: {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': '*' // Enable CORS
    },
    body: JSON.stringify(body)
  };
}