import {
  FIREWALL_NO_ARGS_BEHAVIORS,
  FIREWALL_RATE_LIMIT_BY,
  FIREWALL_RATE_LIMIT_TYPES,
  FIREWALL_WAF_MODES,
} from '../../../../../constants';

const setRateLimitBehaviorSchema = {
  type: 'object',
  properties: {
    type: {
      type: 'string',
      enum: ['set_rate_limit'],
      errorMessage: "The 'type' field must be a valid set_rate_limit behavior type.",
    },
    attributes: {
      type: 'object',
      properties: {
        type: {
          type: 'string',
          enum: FIREWALL_RATE_LIMIT_TYPES,
          default: 'second',
          errorMessage: `The rate limit type must be one of: ${FIREWALL_RATE_LIMIT_TYPES.join(', ')}`,
        },
        limitBy: {
          type: 'string',
          enum: FIREWALL_RATE_LIMIT_BY,
          errorMessage: `The rate limit must be applied by one of: ${FIREWALL_RATE_LIMIT_BY.join(', ')}`,
        },
        averageRateLimit: {
          type: 'string',
          errorMessage: 'The averageRateLimit must be a string',
        },
        maximumBurstSize: {
          type: 'string',
          errorMessage: 'The maximumBurstSize must be a string',
        },
      },
      required: ['limitBy', 'averageRateLimit'],
      additionalProperties: false,
      errorMessage: {
        additionalProperties: 'No additional properties are allowed in set_rate_limit behavior attributes.',
        required: "The 'limitBy' and 'averageRateLimit' fields are required in set_rate_limit behavior attributes.",
      },
    },
  },
  required: ['type', 'attributes'],
  additionalProperties: false,
};

const setWafRuleSetBehaviorSchema = {
  type: 'object',
  properties: {
    type: {
      type: 'string',
      enum: ['set_waf'],
      errorMessage: "The 'type' field must be a valid set_waf behavior type.",
    },
    attributes: {
      type: 'object',
      properties: {
        mode: {
          type: 'string',
          enum: FIREWALL_WAF_MODES,
          errorMessage: `The mode must be one of: ${FIREWALL_WAF_MODES.join(', ')}`,
        },
        wafId: {
          type: ['string', 'integer'],
          errorMessage: 'The wafId must be a string (name of a WAF in the config) or an integer (WAF id)',
        },
      },
      required: ['mode', 'wafId'],
      additionalProperties: false,
      errorMessage: {
        additionalProperties: 'No additional properties are allowed in the set_waf object',
        required: "Both 'mode' and 'wafId' fields are required in set_waf attributes",
      },
    },
  },
  required: ['type', 'attributes'],
  additionalProperties: false,
};

const setCustomResponseBehaviorSchema = {
  type: 'object',
  properties: {
    type: {
      type: 'string',
      enum: ['set_custom_response'],
      errorMessage: "The 'type' field must be a valid set_custom_response behavior type.",
    },
    attributes: {
      type: 'object',
      properties: {
        statusCode: {
          type: ['integer', 'string'],
          minimum: 200,
          maximum: 499,
          errorMessage: 'The statusCode must be a number or string between 200 and 499',
        },
        contentType: {
          type: 'string',
          maxLength: 255,
          errorMessage: 'The contentType must be a string of at most 255 characters',
        },
        contentBody: {
          type: 'string',
          maxLength: 500,
          errorMessage: 'The contentBody must be a string of at most 500 characters',
        },
      },
      required: ['statusCode'],
      additionalProperties: false,
      errorMessage: {
        additionalProperties: 'No additional properties are allowed in the setCustomResponse object',
        required: "The 'statusCode' field is required in setCustomResponse",
      },
    },
  },
  required: ['type', 'attributes'],
  additionalProperties: false,
};

const noArgsBehaviorSchema = {
  type: 'object',
  properties: {
    type: {
      type: 'string',
      enum: FIREWALL_NO_ARGS_BEHAVIORS,
      errorMessage: "The 'type' field must be a valid firewall no-args behavior type.",
    },
  },
  required: ['type'],
  additionalProperties: false,
  errorMessage: {
    additionalProperties: 'No additional properties are allowed in firewall no-args behaviors.',
    required: "The 'type' field is required in firewall no-args behaviors.",
  },
};

const runFunctionBehaviorSchema = {
  type: 'object',
  properties: {
    type: {
      type: 'string',
      enum: ['run_function'],
      errorMessage: "The 'type' field must be 'run_function' for this behavior.",
    },
    attributes: {
      type: 'object',
      properties: {
        value: {
          oneOf: [
            {
              type: 'string',
              minLength: 1,
              maxLength: 255,
              pattern: '.*',
              errorMessage: "The 'value' field must be a string between 1 and 255 characters.",
            },
            {
              type: 'number',
              minimum: 1,
              errorMessage: "The 'value' field must be a positive number.",
            },
          ],
          errorMessage: "The 'value' field must be a string or positive number.",
        },
      },
      required: ['value'],
      additionalProperties: false,
      errorMessage: {
        additionalProperties: 'No additional properties are allowed in run_function behavior attributes.',
        required: "The 'value' field is required in run_function behavior attributes.",
      },
    },
  },
  required: ['type', 'attributes'],
  additionalProperties: false,
};

const firewallBehaviorSchema = {
  if: { type: 'object', properties: { type: { const: 'run_function' } }, required: ['type'] },
  then: runFunctionBehaviorSchema,
  else: {
    if: { type: 'object', properties: { type: { const: 'set_waf' } }, required: ['type'] },
    then: setWafRuleSetBehaviorSchema,
    else: {
      if: { type: 'object', properties: { type: { const: 'set_rate_limit' } }, required: ['type'] },
      then: setRateLimitBehaviorSchema,
      else: {
        if: { type: 'object', properties: { type: { const: 'set_custom_response' } }, required: ['type'] },
        then: setCustomResponseBehaviorSchema,
        else: noArgsBehaviorSchema,
      },
    },
  },
};

export default firewallBehaviorSchema;
