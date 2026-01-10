/**
 * ErrorExplorer 配置接口
 */
export interface ErrorExplorerConfig {
  /** Webhook URL，用于接收错误报告 */
  webhookUrl: string;
  /** 项目名称 */
  projectName: string;
  /** 环境名称（如：production, development） */
  environment?: string;
  /** 是否启用错误报告 */
  enabled?: boolean;
  /** 用户 ID */
  userId?: string | number;
  /** 用户邮箱 */
  userEmail?: string;
  /** 最大面包屑数量 */
  maxBreadcrumbs?: number;
  /** 请求超时时间（毫秒） */
  timeout?: number;
  /** 重试次数 */
  retries?: number;
  /** 发送前的数据转换函数 */
  beforeSend?: (data: ErrorData) => ErrorData | null;
  /** 传输协议 */
  transport?: 'http' | 'https';
  /** 错误处理回调函数 */
  onError?: (error: Error, context?: Record<string, any>) => void;
  /** 警告处理回调函数 */
  onWarning?: (message: string, context?: Record<string, any>) => void;
  /** 是否启用离线队列 */
  enableOfflineQueue?: boolean;
  /** 最大队列大小 */
  maxQueueSize?: number;
  /** 是否启用速率限制 */
  enableRateLimit?: boolean;
  /** 每分钟最大请求数 */
  maxRequestsPerMinute?: number;
  /** 是否启用熔断器 */
  enableCircuitBreaker?: boolean;
  /** 熔断器失败阈值 */
  circuitBreakerThreshold?: number;
  /** 熔断器超时时间（毫秒） */
  circuitBreakerTimeout?: number;
}

/**
 * 内部 ErrorExplorer 配置接口（所有字段都是必需的）
 */
export interface InternalErrorExplorerConfig {
  webhookUrl: string;
  projectName: string;
  environment: string;
  enabled: boolean;
  userId?: string | number;
  userEmail?: string;
  maxBreadcrumbs: number;
  timeout: number;
  retries: number;
  beforeSend?: (data: ErrorData) => ErrorData | null;
  transport: 'http' | 'https';
  /** 错误处理回调函数 */
  onError: (error: Error, context?: Record<string, any>) => void;
  /** 警告处理回调函数 */
  onWarning: (message: string, context?: Record<string, any>) => void;
  /** 是否启用离线队列 */
  enableOfflineQueue: boolean;
  /** 最大队列大小 */
  maxQueueSize: number;
  /** 是否启用速率限制 */
  enableRateLimit: boolean;
  /** 每分钟最大请求数 */
  maxRequestsPerMinute: number;
  /** 是否启用熔断器 */
  enableCircuitBreaker: boolean;
  /** 熔断器失败阈值 */
  circuitBreakerThreshold: number;
  /** 熔断器超时时间（毫秒） */
  circuitBreakerTimeout: number;
}

/**
 * 错误数据接口
 */
export interface ErrorData {
  /** 错误消息 */
  message: string;
  /** 异常类名 */
  exception_class: string;
  /** 堆栈跟踪 */
  stack_trace: string;
  /** 文件路径 */
  file: string;
  /** 行号 */
  line: number;
  /** 项目名称 */
  project: string;
  /** 环境名称 */
  environment: string;
  /** 时间戳 */
  timestamp: string;
  /** Git 提交哈希 */
  commitHash?: string | null;
  /** HTTP 状态码 */
  http_status?: number;
  /** 请求数据 */
  request?: RequestData;
  /** 服务器数据 */
  server?: ServerData;
  /** 上下文信息 */
  context?: Record<string, any>;
  /** 面包屑记录 */
  breadcrumbs?: Breadcrumb[];
  /** 用户上下文 */
  user?: UserContext;
}

/**
 * 请求数据接口
 */
export interface RequestData {
  /** 请求 URL */
  url?: string;
  /** HTTP 方法 */
  method?: string;
  /** 请求头 */
  headers?: Record<string, string>;
  /** 查询参数 */
  query?: Record<string, any>;
  /** 请求体 */
  body?: any;
  /** IP 地址 */
  ip?: string;
  /** 用户代理 */
  user_agent?: string;
}

/**
 * 服务器数据接口
 */
export interface ServerData {
  /** Node.js 版本 */
  node_version: string;
  /** 平台 */
  platform: string;
  /** 架构 */
  arch: string;
  /** 内存使用量（字节） */
  memory_usage: number;
  /** 运行时间（秒） */
  uptime: number;
  /** 进程 ID */
  pid: number;
}

/**
 * 用户上下文接口
 */
export interface UserContext {
  /** 用户 ID */
  id?: string | number;
  /** 用户邮箱 */
  email?: string;
  /** 用户名 */
  username?: string;
  /** IP 地址 */
  ip?: string;
  [key: string]: any;
}

/**
 * 面包屑记录接口
 */
export interface Breadcrumb {
  /** 消息内容 */
  message: string;
  /** 分类 */
  category: string;
  /** 日志级别 */
  level: 'debug' | 'info' | 'warning' | 'error';
  /** 时间戳 */
  timestamp: string;
  /** 附加数据 */
  data?: Record<string, any>;
}

/**
 * Express 集成选项接口
 */
export interface ExpressOptions {
  /** 是否捕获请求体 */
  captureRequestBody?: boolean;
  /** 是否捕获请求头 */
  captureRequestHeaders?: boolean;
  /** 是否跳过健康检查 */
  skipHealthChecks?: boolean;
  /** 要跳过的路径列表 */
  skipPaths?: string[];
}
